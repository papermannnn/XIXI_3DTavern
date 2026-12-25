// Three-free preset metadata. App.vue imports this so the initial bundle never pulls three.js
// just to render a menu label.
export type EnvPresetName = 'afternoon' | 'dusk' | 'bluehour' | 'night' | 'rain'

export const PRESET_LABELS: Record<EnvPresetName, string> = {
  afternoon: 'Afternoon',
  dusk: 'Dusk',
  bluehour: 'Blue Hour',
  night: 'Night',
  rain: 'Rain',
}
