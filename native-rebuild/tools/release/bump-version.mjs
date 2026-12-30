#!/usr/bin/env node
import fs from 'node:fs';

const [next, explicitBuild] = process.argv.slice(2);
const file = new URL('../../CMakeLists.txt', import.meta.url);
const source = fs.readFileSync(file, 'utf8');
const current = source.match(/^project\(Kongdesktop VERSION ([\d.]+) /m)?.[1];
const build = Number(source.match(/^set\(KONGDESKTOP_RELEASE_BUILD (\d+)\)/m)?.[1]);
if (!current || !build) throw Error('Missing product version or build number');
function parts(version) {
  if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version))
    throw Error('Expected major.minor.patch');
  const fields = version.split('.').map(Number);
  if (fields.some((n) => n > 65535)) throw Error('Windows version fields cannot exceed 65535');
  return fields;
}
const from = parts(current),
  to = parts(next);
const changed = to.findIndex((n, i) => n !== from[i]);
if (changed < 0 || to[changed] < from[changed])
  throw Error(`${next} is not higher than ${current}`);
// Tags can be built from the same source commit; +1 alone would reuse a build number.
function ordinal([major, minor, patch]) {
  if (minor > 999 || patch > 999)
    throw Error('Supply an explicit build number for minor/patch above 999');
  return major * 1000000 + minor * 1000 + patch;
}
const nextBuild =
  explicitBuild === undefined ? build + ordinal(to) - ordinal(from) : Number(explicitBuild);
if (!Number.isInteger(nextBuild) || nextBuild <= build || nextBuild > 2147483647)
  throw Error('Expected a higher positive 32-bit build number');
fs.writeFileSync(
  file,
  source
    .replace(`Kongdesktop VERSION ${current} `, `Kongdesktop VERSION ${next} `)
    .replace(`KONGDESKTOP_RELEASE_BUILD ${build})`, `KONGDESKTOP_RELEASE_BUILD ${nextBuild})`),
);
console.log(`${current} (${build}) -> ${next} (${nextBuild})`);
