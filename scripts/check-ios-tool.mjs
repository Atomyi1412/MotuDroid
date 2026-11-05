import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { Ios, parseJson } = require('../electron/ios.cjs');
const ios = new Ios({ resources: process.cwd() });
const info = parseJson(await ios.run(['version']));
if (info.version !== '1.3.2') throw new Error('Unexpected go-ios version');
console.log('Native iOS CLI ready:', info.version, process.platform, process.arch);
