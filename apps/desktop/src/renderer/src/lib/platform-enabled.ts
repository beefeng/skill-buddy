/** 未出现在禁用集合中的平台默认启用。 */
export function isPlatformEnabled(disabled: readonly string[], id: string): boolean {
  return !disabled.includes(id)
}

/** 返回切换启停后的禁用集合；重复启用或禁用时保持幂等。 */
export function togglePlatformEnabled(
  disabled: readonly string[],
  id: string,
  enabled: boolean,
): string[] {
  if (enabled) return disabled.includes(id) ? disabled.filter((item) => item !== id) : [...disabled]
  return disabled.includes(id) ? [...disabled] : [...disabled, id]
}
