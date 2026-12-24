import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { transformSync } from '@babel/core';

const NAMES = ['EXPO_PUBLIC_AIRALO_LINK_TEMPLATE', 'EXPO_PUBLIC_TRIPCOM_LINK_TEMPLATE', 'EXPO_PUBLIC_12GO_LINK_TEMPLATE', 'EXPO_PUBLIC_OPENTABLE_LINK_TEMPLATE'];

/** A store build has no `process.env`: Expo writes in only the values read by name. This compiles the file as a store build does. */
function storeBuild(file: string): string {
  const caller = { name: 'metro', platform: 'ios', isDev: false, engine: 'hermes', supportsStaticESM: false } as never;
  return transformSync(readFileSync(file, 'utf8'), { filename: file, configFile: false, babelrc: false, presets: ['babel-preset-expo'], caller })!.code!;
}

describe('partner templates in a store build', () => {
  const before = { ...process.env };
  afterEach(() => { process.env = { ...before }; });

  it('every template’s value is written into the app', () => {
    for (const n of NAMES) process.env[n] = `https://${n.toLowerCase()}.test/{url}`;
    const code = storeBuild('utils/partnerLinks.ts');
    for (const n of NAMES) expect(code).toContain(`https://${n.toLowerCase()}.test/{url}`);
  });

  it('no screen passes the whole process.env, which is empty there', () => {
    const files = ['app', 'components', 'hooks', 'services', 'utils'].flatMap((dir) =>
      (readdirSync(dir, { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f)).map((f) => join(dir, f)),
    );
    expect(files.length).toBeGreaterThan(200);
    expect(files.filter((f) => readFileSync(f, 'utf8').includes('(process.env)'))).toEqual([]);
  });
});
