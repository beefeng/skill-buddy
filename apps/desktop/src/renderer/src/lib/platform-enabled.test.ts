import { describe, expect, it } from 'vitest'
import { isPlatformEnabled, togglePlatformEnabled } from './platform-enabled.js'

describe('platform enable state', () => {
  it('defaults platforms to enabled when absent from the disabled list', () => {
    expect(isPlatformEnabled([], 'codex')).toBe(true)
    expect(isPlatformEnabled(['cursor'], 'codex')).toBe(true)
    expect(isPlatformEnabled(['cursor'], 'cursor')).toBe(false)
  })

  it('toggles ids idempotently', () => {
    expect(togglePlatformEnabled([], 'cursor', false)).toEqual(['cursor'])
    expect(togglePlatformEnabled(['cursor'], 'cursor', false)).toEqual(['cursor'])
    expect(togglePlatformEnabled(['cursor', 'codex'], 'cursor', true)).toEqual(['codex'])
    expect(togglePlatformEnabled(['codex'], 'cursor', true)).toEqual(['codex'])
  })
})
