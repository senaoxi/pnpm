import { defineConfig } from 'limina';

export default defineConfig({
  scope: {
    checkers: {
      auto: {
        exclude: [],
        useTsgo: true,
      },
      // .meta-updater is an activated workspace package whose leading dot is skipped by auto **/tsconfig.json discovery.
      tsgo: {
        include: ['.meta-updater/tsconfig.json'],
      },
    },
  },
  proof: {
    allowlist: [
      {
        file: '__typings__/index.d.ts',
        reason:
          'Shared ambient workspace typings loaded via compilerOptions.types across workspace projects.',
      },
      {
        file: '__typings__/local.d.ts',
        reason:
          'Shared ambient workspace typings referenced from __typings__/index.d.ts.',
      },
      {
        file: '__typings__/typed.d.ts',
        reason:
          'Shared ambient workspace typings referenced from __typings__/index.d.ts.',
      },
      {
        file: 'limina.config.mts',
        reason:
          'Root Limina configuration module; repository root intentionally has no default tsconfig.json.',
      },
      {
        file: 'fetching/binary-fetcher/scripts/create-fixtures.ts',
        reason:
          'Standalone fixture-generation script executed directly with node --experimental-strip-types.',
      },
      {
        file: 'pnpm/artifacts/exe/scripts/build-artifacts.ts',
        reason:
          'Standalone Node build script inside @pnpm/exe, which intentionally has no tsconfig.json.',
      },
      {
        file: 'pnpm/artifacts/exe/test/setup.test.ts',
        reason:
          'Jest test inside @pnpm/exe, which intentionally has no tsconfig.json.',
      },
      {
        file: 'pnpm/bundle-deps.ts',
        reason:
          'Standalone esbuild bundling helper outside pnpm/src and pnpm/test.',
      },
      {
        file: 'pnpm/bundle.ts',
        reason:
          'Standalone esbuild CLI bundler script outside pnpm/src and pnpm/test.',
      },
    ],
  },
});
