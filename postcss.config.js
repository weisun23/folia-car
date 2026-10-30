import { androidLegacyStyles, androidViewportUnits } from './dev/android/compatibility.mjs';
import tailwindcss from '@tailwindcss/postcss';
import autoprefixer from 'autoprefixer';
import presetEnv from 'postcss-preset-env';

export default {
  plugins: [
    tailwindcss(),
    ...(process.env.FOLIA_ANDROID === 'true' ? [androidViewportUnits(), presetEnv({
      browsers: 'Chrome >= 74', stage: 2, preserve: true, autoprefixer: false,
      features: { 'custom-properties': false, 'has-pseudo-class': false },
    }), androidLegacyStyles()] : []),
    autoprefixer(),
  ],
};
