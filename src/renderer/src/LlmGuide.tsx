import { useState } from 'react'
import { t } from '../../shared/i18n'
import { Dialog } from './ui/Dialog'

const providers = {
  NanoGPT: {
    billing: 'https://nano-gpt.com/balance',
    keys: 'https://nano-gpt.com/api',
    url: 'https://api.nano-gpt.com/api/v1'
  },
  OpenAI: {
    billing: 'https://platform.openai.com/settings/organization/billing/overview',
    keys: 'https://platform.openai.com/api-keys',
    url: 'https://api.openai.com/v1'
  }
}

export function LlmGuide({ onClose, onSetup }: { onClose: () => void; onSetup: (url: string) => void }) {
  const [name, setName] = useState<keyof typeof providers>('NanoGPT')
  const provider = providers[name]
  return (
    <Dialog title={t('shell.guide.title')} onClose={onClose} className="llm-guide">
      <p>{t('shell.guide.intro')}</p>
      <h2>{t('shell.guide.choose')}</h2>
      <div className="row">
        {(['NanoGPT', 'OpenAI'] as const).map((option) => (
          <button key={option} className={name === option ? '' : 'secondary'} aria-pressed={name === option} onClick={() => setName(option)}>
            {option}
          </button>
        ))}
      </div>
      <p>{t(name === 'NanoGPT' ? 'shell.guide.nano' : 'shell.guide.openai')}</p>
      <a href={provider.billing} target="_blank" rel="noopener noreferrer">{t('shell.guide.billing', { name })} ↗</a>
      <h2>{t('shell.guide.keyTitle')}</h2>
      <p>{t('shell.guide.key')}</p>
      <a href={provider.keys} target="_blank" rel="noopener noreferrer">{t('shell.guide.keys', { name })} ↗</a>
      <h2>{t('shell.guide.connect')}</h2>
      <p>{t('shell.guide.path')}</p>
      <div className="guide-url">{t('shell.settings.baseUrl')} <code>{provider.url}</code></div>
      <p>{t('shell.guide.model')}</p>
      <p>{t('shell.guide.test')}</p>
      <details>
        <summary>{t('shell.guide.trouble')}</summary>
        <ul>
          <li>{t('shell.guide.auth')}</li>
          <li>{t('shell.guide.funds')}</li>
          <li>{t('shell.guide.missing')}</li>
        </ul>
      </details>
      <button onClick={() => onSetup(provider.url)}>{t('shell.guide.open')}</button>
    </Dialog>
  )
}
