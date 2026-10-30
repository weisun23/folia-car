import type { DualTheme } from '../../types';
import { readSavedCustomTheme } from '../../utils/appearanceCodec';
import { readStoredLastAppliedThemePointer } from '../themePreferences';
import { getLastDualTheme } from '../themeCache';

/** 读取当前实际生效的主题，供外观配置导出使用。 */
export async function readEffectiveExportTheme(): Promise<DualTheme | null> {
  const pointer = readStoredLastAppliedThemePointer();
  if (pointer === 'ai') return (await getLastDualTheme()) ?? null;
  if (pointer === 'custom') return readSavedCustomTheme() ?? null;
  return null;
}
