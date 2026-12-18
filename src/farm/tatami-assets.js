// Build-time list of the imported veranda maps (scripts/tatami/vite-plugin.mjs).
// null when none were imported. Kept apart from tatami.js so node tests can
// load the runtime without Vite.
export { default } from 'virtual:tatami-engawa'
