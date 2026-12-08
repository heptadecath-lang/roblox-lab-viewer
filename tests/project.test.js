import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { checkProject, classifyFile, buildTree } from '../app/src/main/assets/web/js/luau/project.js';

const ROOT = 'app/src/main/assets/project/';
const manifest = JSON.parse(fs.readFileSync(ROOT + 'manifest.json', 'utf8'));
const real = Object.fromEntries(manifest.files.map((p) => [p, fs.readFileSync(path.join(ROOT, p), 'utf8')]));
const LAYOUT = real['src/ReplicatedStorage/LabLayout.lua'];

test('classifyFile', () => {
  assert.deepEqual(classifyFile('a/B.server.lua'), { name: 'B', className: 'Script' });
  assert.deepEqual(classifyFile('a/B.client.luau'), { name: 'B', className: 'LocalScript' });
  assert.deepEqual(classifyFile('a/B.lua'), { name: 'B', className: 'ModuleScript' });
  assert.equal(classifyFile('docs/MAP.md'), null);
});

test('реальный проект X-18: 9 скриптов, 0 ошибок, 0 предупреждений', () => {
  const r = checkProject(real);
  assert.equal(r.summary.files, 9);
  const bad = r.scripts.flatMap((s) => s.issues.filter((i) => i.severity !== 'info').map((i) => `${s.name}:${i.line} ${i.message}`));
  assert.deepEqual(bad, []);
  assert.deepEqual(r.docs, ['docs/MAP.md']);
  assert.ok(r.runtimeNames.includes('StalkerLab') && r.runtimeNames.includes('Doors') && r.runtimeNames.includes('DoorRemote'));
  const kp = r.scripts.find((s) => s.name === 'KeypadClient');
  assert.equal(kp.className, 'LocalScript');
  assert.equal(kp.location, 'StarterPlayer/StarterPlayerScripts/KeypadClient');
});

const proj = (extra) => ({ 'src/ReplicatedStorage/LabLayout.lua': LAYOUT, ...extra });
const issuesOf = (files, name) => checkProject(files).scripts.find((s) => s.name === name).issues;

test('WaitForChild несуществующего объекта — ошибка с номером строки', () => {
  const iss = issuesOf(proj({
    'src/ServerScriptService/A.server.lua': 'local RS = game:GetService("ReplicatedStorage")\nlocal x = 1\nlocal L = RS:WaitForChild("LabLayuot")\n',
  }), 'A');
  assert.equal(iss.length, 1);
  assert.equal(iss[0].severity, 'error');
  assert.equal(iss[0].line, 3);
  assert.match(iss[0].message, /LabLayuot.*infinite yield/);
});

test('require: Script вместо ModuleScript, и require несуществующего', () => {
  const files = proj({
    'src/ServerScriptService/Build.server.lua': 'print(1)',
    'src/ServerScriptService/B.server.lua': 'local SSS = game:GetService("ServerScriptService")\nlocal m = require(SSS:WaitForChild("Build"))\nlocal n = require(SSS:WaitForChild("Nope"))\n',
  });
  const iss = issuesOf(files, 'B');
  assert.equal(iss.filter((i) => i.severity === 'error').length, 2);
  assert.ok(iss.some((i) => i.line === 2 && /нужен ModuleScript/.test(i.message)));
  assert.ok(iss.some((i) => i.line === 3 && /Nope/.test(i.message)));
});

test('синтаксическая ошибка: строка, остальные файлы проверяются', () => {
  const files = proj({
    'src/ServerScriptService/Bad.server.lua': 'local a = 1\nif a then\n  print(a)\n',
    'src/ServerScriptService/Good.server.lua': 'local x = 0\nx += 1\nx ..= ""',
  });
  const r = checkProject(files);
  const bad = r.scripts.find((s) => s.name === 'Bad');
  assert.equal(bad.errors, 1);
  assert.match(bad.issues[0].message, /Синтаксическая ошибка/);
  assert.ok(bad.issues[0].line >= 2);
  assert.equal(r.scripts.find((s) => s.name === 'Good').errors, 0);
});

test('валидный Luau не помечается: +=, ..=, continue, local, типы', () => {
  const src = [
    'local n: number = 0', 'local s = ""', 'n += 1', 's ..= "a"', 'n -= 1', 'n *= 2',
    'for i = 1, 3 do if i == 2 then continue end n += i end',
    'type P = { x: number }', 'local p: P = { x = 1 }', 'p.x //= 1', 'print(`n={n}`)',
  ].join('\n');
  const iss = issuesOf(proj({ 'src/ServerScriptService/V.server.lua': src }), 'V');
  assert.deepEqual(iss, []);
});

test('WaitForChild с таймаутом — предупреждение; FindFirstChild — предупреждение', () => {
  const iss = issuesOf(proj({
    'src/ServerScriptService/T.server.lua': 'local W = game:GetService("Workspace")\nW:WaitForChild("Ghost", 3)\nW:FindFirstChild("Ghost")\n',
  }), 'T');
  assert.deepEqual(iss.map((i) => [i.line, i.severity]), [[2, 'warn'], [3, 'warn']]);
});

test('объекты, созданные скриптом (Name + Parent), считаются существующими', () => {
  const files = proj({
    'src/ServerScriptService/Make.server.lua': 'local f = Instance.new("Folder")\nf.Name = "Spawned"\nf.Parent = workspace\nlocal function mk(n) local g = Instance.new("Folder") g.Name = n g.Parent = f return g end\nmk("Inner")\n',
    'src/ServerScriptService/Use.server.lua': 'local s = workspace:WaitForChild("Spawned")\nlocal i = s:WaitForChild("Inner")\n',
  });
  assert.deepEqual(issuesOf(files, 'Use'), []);
});

test('неизвестный сервис и LocalScript в ServerScriptService', () => {
  const files = proj({
    'src/ServerScriptService/S.server.lua': 'local w = game:GetService("Workspac")\nlocal p = game:GetService("Players").LocalPlayer\n',
    'src/ServerScriptService/C.client.lua': 'print(1)',
  });
  const s = issuesOf(files, 'S');
  assert.ok(s.some((i) => i.line === 1 && i.severity === 'error' && /Workspac/.test(i.message)));
  assert.ok(s.some((i) => i.line === 2 && i.severity === 'warn' && /LocalPlayer/.test(i.message)));
  assert.ok(issuesOf(files, 'C').some((i) => /LocalScript в ServerScriptService/.test(i.message)));
});

test('script.Parent и каталоги в дереве', () => {
  const files = {
    'src/ServerScriptService/Sub/Main.server.lua': 'local h = script.Parent:WaitForChild("Helper")\nlocal g = script.Parent:WaitForChild("Missing")\nrequire(h)',
    'src/ServerScriptService/Sub/Helper.lua': 'return {}',
  };
  const iss = issuesOf(files, 'Main');
  assert.equal(iss.length, 1);
  assert.equal(iss[0].line, 2);
});

test('путь без имени сервиса — запасное размещение', () => {
  const t = buildTree({ 'scripts/Foo.server.lua': 'x', 'scripts/Bar.lua': 'y' });
  assert.deepEqual(t.entries.map((e) => e.location).sort(), ['ReplicatedStorage/Bar', 'ServerScriptService/Foo']);
});
