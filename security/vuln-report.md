# Dependency Vulnerability Report

**Generated:** 2026-12-25T20:41:52.136Z
**Policy:** unmitigated High/Critical advisories block; exact local patches must be registered, digest-bound, behavior-tested, and unexpired; Moderate/Low remain reported
**Command:** `pnpm audit --json --audit-level=high`
**Expected package manager:** `pnpm@10.26.1`
**Observed package manager:** `pnpm@10.26.1`
**Package-manager attestation:** PASS
**Version-check timeout:** 10000 ms
**Command exit status:** 1
**Command termination signal:** NONE
**Audit timeout:** 120000 ms
**Parsed schema:** legacy-advisories
**Total dependencies reported by audit:** 1857

## Blocking verdict

PASS — no parsed High/Critical advisory.

## Parsed counts

| Severity | Count |
|---|---:|
| Critical | 0 |
| High | 0 |
| Moderate | 5 |
| Low | 1 |

## Reported Moderate / Low findings

| Package | Advisory | Severity | Vulnerable range |
|---|---|---|---|
| `fast-xml-parser` | [GHSA-7cfw-w2rf-f3jc](https://github.com/advisories/GHSA-7cfw-w2rf-f3jc) | MODERATE | `<=5.12.0` |
| `hono` | [GHSA-fchq-xxfc-3c5m](https://github.com/advisories/GHSA-fchq-xxfc-3c5m) | LOW | `<4.13.26` |
| `postcss-selector-parser` | [GHSA-67xj-gfww-g738](https://github.com/advisories/GHSA-67xj-gfww-g738) | MODERATE | `>=7.0.0 <7.1.8` |
| `semver` | [GHSA-rfgr-cjwv-66j6](https://github.com/advisories/GHSA-rfgr-cjwv-66j6) | MODERATE | `>=7.0.0 <7.8.6` |
| `semver` | [GHSA-rfgr-cjwv-66j6](https://github.com/advisories/GHSA-rfgr-cjwv-66j6) | MODERATE | `>=6.0.0 <6.3.2` |

## Workspace overrides

| Package | Pinned version |
|---|---|
| `@types/react` | `19.2.15` |
| `@types/react-dom` | `^19.2.3` |
| `react` | `19.1.0` |
| `react-dom` | `19.1.0` |
| `path-to-regexp` | `8.4.2` |
| `serve-handler>path-to-regexp` | `3.3.0` |
| `brace-expansion` | `5.0.12` |
| `minimatch@3>brace-expansion` | `1.1.21` |
| `minimatch@5>brace-expansion` | `2.1.7` |
| `minimatch@9>brace-expansion` | `2.1.7` |
| `minimatch@10` | `11.0.10` |
| `minimatch@11` | `11.0.10` |
| `glob@>=9.0.0 <14.0.6` | `14.0.6` |
| `cross-spawn@>=7.0.0 <7.1.1` | `7.1.1` |
| `terser@>=5.0.0 <5.51.3` | `5.51.3` |
| `braces` | `link:packages/braces-safe` |
| `fflate` | `0.8.3` |
| `vite` | `8.1.7` |
| `form-data@2` | `2.5.6` |
| `form-data@4` | `4.0.6` |
| `lodash` | `4.18.1` |
| `micromatch>picomatch` | `2.3.2` |
| `tinyglobby>picomatch` | `4.0.4` |
| `@tootallnate/once` | `3.0.1` |
| `@esbuild-kit/core-utils>esbuild` | `0.28.1` |
| `protobufjs` | `7.6.6` |
| `protocol-buffers-schema` | `^3.6.1` |
| `proxy-addr` | `2.0.8` |
| `@xmldom/xmldom` | `^0.9.12` |
| `fast-xml-parser` | `^5.12.0` |
| `postcss` | `8.5.23` |
| `uuid` | `^14.0.0` |
| `qs` | `6.16.1` |
| `ws` | `^8.23.0` |
| `hono` | `4.13.16` |
| `@hono/node-server` | `2.1.7` |
| `browserslist` | `4.28.7` |
| `body-parser` | `2.4.0` |
| `zod` | `4.6.6` |
| `compression` | `1.8.2` |
| `image-size` | `link:packages/image-size-safe` |
| `shell-quote` | `1.11.0` |
| `source-map-js` | `1.2.2` |
| `@modelcontextprotocol/sdk` | `1.32.0` |
| `tsx>esbuild` | `0.28.1` |
| `vite>esbuild` | `0.28.1` |
| `drizzle-kit>esbuild` | `0.28.1` |
| `esbuild-register>esbuild` | `0.28.1` |
| `undici` | `>=6.28.1 <7` |
| `@grpc/grpc-js` | `>=1.14.5` |
| `adm-zip` | `>=0.6.1` |
| `js-yaml@>=4.0.0 <4.3.2` | `4.3.2` |
| `js-yaml@>=5.0.0 <5.2.2` | `5.2.2` |
| `js-yaml@>=3.0.0 <4.0.0` | `3.15.2` |
| `nanoid@<4` | `3.3.18` |
| `nanoid@>=4 <5.1.16` | `5.1.16` |
| `ip-address` | `10.7.4` |
| `fast-uri` | `^3.1.9` |
| `linkify-it` | `5.0.2` |
| `sharp` | `0.35.5` |
| `nodemailer` | `10.1.4` |
| `@opentelemetry/propagator-jaeger` | `2.9.0` |
| `dompurify` | `3.5.1` |
| `fast-copy` | `4.1.2` |
| `postcss-selector-parser` | `7.1.6` |
| `@opentelemetry/instrumentation-cassandra-driver` | `0.66.0` |
| `@opentelemetry/instrumentation-knex` | `0.65.0` |
| `@opentelemetry/instrumentation-mongoose` | `0.67.0` |
| `@opentelemetry/instrumentation-mysql2` | `0.67.0` |
| `@opentelemetry/instrumentation-mysql` | `0.67.0` |
| `@opentelemetry/instrumentation-oracledb` | `0.46.0` |
| `@opentelemetry/instrumentation-pg` | `0.73.0` |
| `@opentelemetry/instrumentation-tedious` | `0.40.0` |
| `@opentelemetry/instrumentation-http` | `0.222.0` |
| `@opentelemetry/core` | `>=2.8.0` |
| `tar` | `7.5.21` |
| `@esbuild-kit/esm-loader` | `npm:tsx@^4.21.0` |
| `@expo/ngrok-bin>@expo/ngrok-bin-darwin-arm64` | `-` |
| `@expo/ngrok-bin>@expo/ngrok-bin-darwin-x64` | `-` |
| `@expo/ngrok-bin>@expo/ngrok-bin-freebsd-ia32` | `-` |
| `@expo/ngrok-bin>@expo/ngrok-bin-freebsd-x64` | `-` |
| `@expo/ngrok-bin>@expo/ngrok-bin-linux-arm` | `-` |
| `@expo/ngrok-bin>@expo/ngrok-bin-linux-arm64` | `-` |
| `@expo/ngrok-bin>@expo/ngrok-bin-linux-ia32` | `-` |
| `@expo/ngrok-bin>@expo/ngrok-bin-sunos-x64` | `-` |
| `@expo/ngrok-bin>@expo/ngrok-bin-win32-ia32` | `-` |
| `@tailwindcss/oxide>@tailwindcss/oxide-android-arm64` | `-` |
| `@tailwindcss/oxide>@tailwindcss/oxide-darwin-arm64` | `-` |
| `@tailwindcss/oxide>@tailwindcss/oxide-darwin-x64` | `-` |
| `@tailwindcss/oxide>@tailwindcss/oxide-freebsd-x64` | `-` |
| `@tailwindcss/oxide>@tailwindcss/oxide-linux-arm-gnueabihf` | `-` |
| `@tailwindcss/oxide>@tailwindcss/oxide-linux-arm64-gnu` | `-` |
| `@tailwindcss/oxide>@tailwindcss/oxide-linux-arm64-musl` | `-` |
| `@tailwindcss/oxide>@tailwindcss/oxide-linux-x64-musl` | `-` |
| `@tailwindcss/oxide>@tailwindcss/oxide-win32-arm64-msvc` | `-` |
| `esbuild` | `0.28.1` |
| `esbuild>@esbuild/aix-ppc64` | `-` |
| `esbuild>@esbuild/android-arm` | `-` |
| `esbuild>@esbuild/android-arm64` | `-` |
| `esbuild>@esbuild/android-x64` | `-` |
| `esbuild>@esbuild/darwin-arm64` | `-` |
| `esbuild>@esbuild/darwin-x64` | `-` |
| `esbuild>@esbuild/freebsd-arm64` | `-` |
| `esbuild>@esbuild/freebsd-x64` | `-` |
| `esbuild>@esbuild/linux-arm` | `-` |
| `esbuild>@esbuild/linux-arm64` | `-` |
| `esbuild>@esbuild/linux-ia32` | `-` |
| `esbuild>@esbuild/linux-loong64` | `-` |
| `esbuild>@esbuild/linux-mips64el` | `-` |
| `esbuild>@esbuild/linux-ppc64` | `-` |
| `esbuild>@esbuild/linux-riscv64` | `-` |
| `esbuild>@esbuild/linux-s390x` | `-` |
| `esbuild>@esbuild/netbsd-arm64` | `-` |
| `esbuild>@esbuild/netbsd-x64` | `-` |
| `esbuild>@esbuild/openbsd-arm64` | `-` |
| `esbuild>@esbuild/openbsd-x64` | `-` |
| `esbuild>@esbuild/openharmony-arm64` | `-` |
| `esbuild>@esbuild/sunos-x64` | `-` |
| `esbuild>@esbuild/win32-arm64` | `-` |
| `esbuild>@esbuild/win32-ia32` | `-` |
| `lightningcss>lightningcss-android-arm64` | `-` |
| `lightningcss>lightningcss-darwin-arm64` | `-` |
| `lightningcss>lightningcss-darwin-x64` | `-` |
| `lightningcss>lightningcss-freebsd-x64` | `-` |
| `lightningcss>lightningcss-linux-arm-gnueabihf` | `-` |
| `lightningcss>lightningcss-linux-arm64-gnu` | `-` |
| `lightningcss>lightningcss-linux-arm64-musl` | `-` |
| `lightningcss>lightningcss-linux-x64-musl` | `-` |
| `lightningcss>lightningcss-win32-arm64-msvc` | `-` |
| `rollup>@rollup/rollup-android-arm-eabi` | `-` |
| `rollup>@rollup/rollup-android-arm64` | `-` |
| `rollup>@rollup/rollup-darwin-arm64` | `-` |
| `rollup>@rollup/rollup-darwin-x64` | `-` |
| `rollup>@rollup/rollup-freebsd-arm64` | `-` |
| `rollup>@rollup/rollup-freebsd-x64` | `-` |
| `rollup>@rollup/rollup-linux-arm-gnueabihf` | `-` |
| `rollup>@rollup/rollup-linux-arm-musleabihf` | `-` |
| `rollup>@rollup/rollup-linux-arm64-gnu` | `-` |
| `rollup>@rollup/rollup-linux-arm64-musl` | `-` |
| `rollup>@rollup/rollup-linux-loong64-gnu` | `-` |
| `rollup>@rollup/rollup-linux-loong64-musl` | `-` |
| `rollup>@rollup/rollup-linux-ppc64-gnu` | `-` |
| `rollup>@rollup/rollup-linux-ppc64-musl` | `-` |
| `rollup>@rollup/rollup-linux-riscv64-gnu` | `-` |
| `rollup>@rollup/rollup-linux-s390x-gnu` | `-` |
| `rollup>@rollup/rollup-linux-x64-musl` | `-` |
| `rollup>@rollup/rollup-openbsd-x64` | `-` |
| `rollup>@rollup/rollup-openharmony-arm64` | `-` |
| `rollup>@rollup/rollup-win32-arm64-msvc` | `-` |
| `rollup>@rollup/rollup-win32-ia32-msvc` | `-` |
| `rollup>@rollup/rollup-win32-x64-gnu` | `-` |
| `vitest` | `^4.1.12` |
| `@vitest/mocker` | `^4.1.12` |

_CI fails closed on unmitigated High/Critical findings, expired or mismatched local patch evidence, and audit execution/parser failure. Moderate/Low findings remain visible and non-promotional._
