import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { fileURLToPath } from "node:url";

export async function resolve(specifier, context, nextResolve) {
    if (
        (specifier.startsWith("./") || specifier.startsWith("../")) &&
        !/\.(ts|tsx|js|mjs|cjs|json)$/i.test(specifier)
    ) {
        const parentUrl = context.parentURL;
        for (const ext of [".ts", ".tsx", ".js"]) {
            const candidateUrl = new URL(`${specifier}${ext}`, parentUrl);
            if (existsSync(fileURLToPath(candidateUrl))) {
                return nextResolve(candidateUrl.href, context);
            }
        }
    }

    return nextResolve(specifier, context);
}

export async function load(url, context, nextLoad) {
    if (url.endsWith(".ts")) {
        const source = await readFile(new URL(url), "utf8");
        return {
            format: "module",
            shortCircuit: true,
            source: stripTypeScriptTypes(source),
        };
    }

    return nextLoad(url, context);
}
