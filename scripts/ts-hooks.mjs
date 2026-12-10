/**
 * Lets Node run the site's TypeScript directly: Node 22.18+ strips the types itself, and this hook
 * adds the ".ts" that the source's extensionless relative imports leave out (Vite resolves those
 * for the site build).
 *
 *   node --import ./scripts/ts-hooks.mjs scripts/diff-fixtures.ts
 */
import { registerHooks } from 'node:module';

registerHooks({
  resolve(specifier, context, nextResolve) {
    const relative = specifier.startsWith('./') || specifier.startsWith('../');
    if (relative && !/\.[cm]?[jt]s$/.test(specifier)) {
      return nextResolve(`${specifier}.ts`, context);
    }
    return nextResolve(specifier, context);
  },
});
