import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export async function resolve(specifier, context, nextResolve) {
  if (
    (specifier.startsWith('./') || specifier.startsWith('../')) &&
    !specifier.endsWith('.ts') &&
    !specifier.endsWith('.tsx') &&
    !specifier.endsWith('.js') &&
    !specifier.endsWith('.mjs') &&
    context.parentURL?.startsWith('file://')
  ) {
    const tsCandidate = new URL(`${specifier}.ts`, context.parentURL);
    if (existsSync(fileURLToPath(tsCandidate))) {
      return nextResolve(tsCandidate.href, context);
    }
  }
  return nextResolve(specifier, context);
}
