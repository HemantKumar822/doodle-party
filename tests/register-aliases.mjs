import { registerHooks } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

registerHooks({
    resolve(specifier, context, nextResolve) {
        if (specifier.startsWith('@/')) {
            const filePath = resolve(process.cwd(), `${specifier.slice(2)}.ts`);
            return nextResolve(pathToFileURL(filePath).href, context);
        }

        return nextResolve(specifier, context);
    },
});
