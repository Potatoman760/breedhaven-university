type Node = { class_type: string; inputs: Record<string, unknown> }

/** Adapt a private copy after binding so per-job dimensions cannot undo the memory limit.
 * The bundle checker uses the same transformation on its own copy. */
export function applyLowVram(file: string, prompt: Record<string, unknown>): void {
  const nodes = prompt as Record<string, Node>
  const video = file === 'minimax h3 eros RTX.json' || file === 'minimax h3 eros AMD.json'
  const image = file === 'krea2 comic book.json' || file === 'krea2 comic book sprite.json'
  if (!video && !image) return

  for (const node of Object.values(nodes)) {
    const inputs = node?.inputs
    if (!inputs) continue
    if (node.class_type === 'VAEDecode') {
      node.class_type = 'VAEDecodeTiled'
      Object.assign(inputs, { tile_size: 256, overlap: 64, temporal_size: 32, temporal_overlap: 8 })
    }
    if (image && node.class_type === 'CLIPLoader') inputs.device = 'cpu'
    if (image && node.class_type === 'EmptyLatentImage') {
      const { width, height } = inputs
      if (typeof width !== 'number' || typeof height !== 'number') continue
      const scale = Math.min(1, 960 / Math.max(width, height), 720 / Math.sqrt(width * height))
      if (scale < 1) {
        inputs.width = Math.max(64, Math.floor(width * scale / 16) * 16)
        inputs.height = Math.max(64, Math.floor(height * scale / 16) * 16)
      }
    }
  }
  if (!video) return

  // Keep H3's quantized encoder on its normal device. Match both conditioning
  // frames to the latent, preserving the duration, audio and optional end frame.
  for (const node of Object.values(nodes)) {
    if (node?.class_type === 'MiniMaxH3ImageToVideo' || node?.class_type === 'ImageResizeKJv2') {
      Object.assign(node.inputs, { width: 512, height: 288 })
    }
  }
  const combine = Object.values(nodes).find((node) => node?.class_type === 'VHS_VideoCombine')
  const link = combine?.inputs.images
  if (combine && Array.isArray(link)) {
    const upscale = nodes[link[0]]
    if (upscale && ['RTXVideoSuperResolution', 'AMDVideoSuperResolution'].includes(upscale.class_type)) {
      combine.inputs.images = upscale.inputs.images
      delete nodes[link[0]]
    }
  }
  for (const [id, node] of Object.entries(nodes)) {
    const unusedResize = node?.class_type === 'ImageResizeKJv2' && !node.inputs.image
    if (unusedResize || node?.class_type === 'Ratio to Size' || node?.class_type === 'PixaromaLabel') delete nodes[id]
  }
}
