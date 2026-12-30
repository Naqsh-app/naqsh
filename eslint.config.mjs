// Only the mistakes that types cannot see: a hook after a return makes a whole screen fail.
import hooks from 'eslint-plugin-react-hooks'
import ts from 'typescript-eslint'
export default [{ files: ['src/renderer/**/*.{ts,tsx}'], ignores: ['src/renderer/**/vendor/**'], languageOptions: { parser: ts.parser }, plugins: { 'react-hooks': hooks }, linterOptions: { reportUnusedDisableDirectives: 'off' }, rules: { 'react-hooks/rules-of-hooks': 'error' } }]
