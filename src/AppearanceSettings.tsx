import type { Locale } from './plan';

export const themes = ['light', 'dark', 'system'] as const;
export const textSizes = ['standard', 'large', 'extraLarge'] as const;
export type Appearance = {
  theme: typeof themes[number];
  textSize: typeof textSizes[number];
};

const labels = {
  en: {
    heading: 'Appearance', device: 'These settings apply on this device.',
    theme: 'Theme', light: 'Light', dark: 'Dark', system: 'Match device',
    textSize: 'Text size', standard: 'Standard', large: 'Large', extraLarge: 'Extra large',
  },
  'zh-CN': {
    heading: '外观', device: '这些设置仅适用于此设备。',
    theme: '主题', light: '浅色', dark: '深色', system: '跟随系统',
    textSize: '文字大小', standard: '标准', large: '大', extraLarge: '特大',
  },
};

export function AppearanceSettings({ locale, appearance, onChange }: {
  locale: Locale; appearance: Appearance; onChange: (appearance: Appearance) => void;
}) {
  const t = labels[locale];
  return <section className="appearance-settings">
    <h2>{t.heading}</h2>
    <small>{t.device}</small>
    <div className="appearance-controls">
      <label>{t.theme}<select aria-label={t.theme} value={appearance.theme} onChange={(event) => {
        const theme = themes.find((choice) => choice === event.target.value);
        if (theme) onChange({ ...appearance, theme });
      }}>{themes.map((choice) => <option key={choice} value={choice}>{t[choice]}</option>)}</select></label>
      <label>{t.textSize}<select aria-label={t.textSize} value={appearance.textSize} onChange={(event) => {
        const textSize = textSizes.find((choice) => choice === event.target.value);
        if (textSize) onChange({ ...appearance, textSize });
      }}>{textSizes.map((choice) => <option key={choice} value={choice}>{t[choice]}</option>)}</select></label>
    </div>
  </section>;
}
