import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ComfyBundleSettingsSchema, defaultsFor } from '../../shared/comfy'
import { bundleDir, readBundle, readBundleSettings } from './bundle'
import { applyLowVram } from './lowVram'
import { applyBindings, unplugLastFrame } from './graph'
import { loadWorkflows, resolveWorkflow, unusedVideoWorkflows } from './workflows'

const PACK_DIR = join(__dirname, '../../../content/default')
const RTX = 'minimax h3 eros RTX.json'
const AMD = 'minimax h3 eros AMD.json'

describe('the clip workflows the game ships', () => {
  const shipped = readBundleSettings(PACK_DIR)
  const { loaded } = loadWorkflows(bundleDir(PACK_DIR), shipped.overrides)

  it('keeps every model and checks the nodes actually sent in low VRAM mode', () => {
    const normal = readBundle(PACK_DIR)
    for (const workflow of readBundle(PACK_DIR, true).workflows) {
      expect(workflow.models).toEqual(normal.workflows.find((w) => w.file === workflow.file)?.models)
      expect(workflow.nodes).toContain('VAEDecodeTiled')
      expect(workflow.nodes.join()).not.toMatch(/SuperResolution/)
    }
  })

  it.each([RTX, AMD])('matches both video inputs to the smaller latent in %s', (file) => {
    const workflow = loaded.find((w) => w.file === file)!
    const { prompt } = applyBindings(workflow.graph, workflow.bindings, { length: 4, firstFrame: 'a.png', lastFrame: 'b.png' })
    applyLowVram(file, prompt)
    for (const id of ['7', '67', '69']) expect(prompt[id]).toMatchObject({ inputs: { width: 512, height: 288 } })
    expect(prompt[7]).toMatchObject({ inputs: { last_frame: ['69', 0] } })
    expect(prompt[55]).toMatchObject({ inputs: { value: 4 } })
    expect(prompt[20]).toMatchObject({ inputs: { images: ['17', 0], audio: ['18', 0] } })
    unplugLastFrame(prompt)
    expect(prompt[7]).not.toHaveProperty('inputs.last_frame')
  })

  it.each(['krea2 comic book.json', 'krea2 comic book sprite.json'])('limits bound sizes in %s only when selected', (file) => {
    const workflow = loaded.find((w) => w.file === file)!
    const { prompt } = applyBindings(workflow.graph, workflow.bindings, { width: 1080, height: 1920 })
    applyLowVram(file, prompt)
    expect(prompt[57]).toMatchObject({ inputs: { width: 528, height: 960 } })
    expect(prompt[53]).toMatchObject({ inputs: { device: 'cpu' } })
    expect(workflow.graph.source[56]).toMatchObject({ class_type: 'VAEDecode' })
  })

  it('has one for each kind of graphics card, each able to make a clip', () => {
    for (const file of [RTX, AMD]) expect(loaded.find((one) => one.file === file)?.bindings.firstFrame).not.toBeNull()
  })

  it('makes clips on RTX until a computer chooses otherwise', () => {
    expect(resolveWorkflow(loaded, '', 'video', defaultsFor(shipped)).workflow?.file).toBe(RTX)
    expect(resolveWorkflow(loaded, '', 'video', defaultsFor({ ...shipped, videoWorkflow: AMD })).workflow?.file).toBe(AMD)
  })

  it('leaves the other card’s workflow out of what is needed', () => {
    expect(unusedVideoWorkflows(bundleDir(PACK_DIR), shipped)).toEqual([AMD])
    expect(unusedVideoWorkflows(bundleDir(PACK_DIR), { ...shipped, videoWorkflow: AMD })).toEqual([RTX])
  })

  it('never writes a computer’s choice into the game’s own settings', () => {
    expect(ComfyBundleSettingsSchema.parse({ ...shipped, videoWorkflow: AMD })).not.toHaveProperty('videoWorkflow')
  })
})
