// Package only the locked production runtime and the public companion files.
import {cpSync,readFileSync,writeFileSync,existsSync,mkdirSync,chmodSync} from 'node:fs'
import {join,resolve,dirname} from 'node:path'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
const root=fileURLToPath(new URL('../',import.meta.url))
const folder=resolve(process.argv[2]||'upstream')
const runtime=join(folder,'.next','standalone')
const commit=execFileSync('git',['-C',folder,'rev-parse','HEAD'],{encoding:'utf8'}).trim()
if(commit!=='60302c52a81f55b264c996d10a921969cb388fa5')throw Error('Unexpected LearnHarness revision')
for(const name of ['data','auth.json','.env','.env.local','device.json','receipts.sqlite']) {
  if(existsSync(join(runtime,name)))throw Error('Unexpected private file')
}
const target=resolve(process.argv[3]||'LearnHarness-Host')
if(existsSync(target))throw Error('Destination already exists')
mkdirSync(target)
for(const name of ['brand','NOTICE.md','GUIDE.md','host','web','sync','mobile','ios','tests','README.md','COMPATIBILITY.md','SYNC-VERIFICATION.md','IPAD-TESTING.md','LICENSE','.github','.gitignore'])cpSync(join(root,name),join(target,name),{recursive:true})
// Next generates relative links to its traced runtime packages. Node's
// default copy turns them into absolute links to the build machine.
cpSync(runtime,join(target,'runtime'),{recursive:true,...(process.platform==='win32'?{dereference:true}:{verbatimSymlinks:true})})
for(const name of ['server.js','.next/required-server-files.json']){
  const file=join(target,'runtime',name)
  const original=readFileSync(file,'utf8')
  writeFileSync(file,original.replaceAll(JSON.stringify(folder).slice(1,-1),'.'))
}
execFileSync('git',['-C',folder,'archive','--format=zip','--output='+join(target,'upstream-source.zip'),'HEAD'])
const win=process.platform==='win32'
cpSync(process.execPath,join(target,win?'node.exe':'node'))
const license=[join(dirname(process.execPath),'LICENSE'),join(dirname(process.execPath),'..','LICENSE')].find(p=>existsSync(p))
if(!license)throw Error('Missing Node license')
cpSync(license,join(target,'NODE-LICENSE.txt'))
const desktop=join(target,'desktop')
cpSync(join(folder,'node_modules/electron/dist'),desktop,{recursive:true})
const app=join(desktop,'resources','app')
mkdirSync(app,{recursive:true})
writeFileSync(join(app,'package.json'),JSON.stringify({name:'learnharness',main:'desktop.cjs'}))
cpSync(join(root,'host/desktop.cjs'),join(app,'desktop.cjs'))
if(win){
  writeFileSync(join(target,'Start.cmd'),'@echo off\r\ncd /d "%~dp0"\r\nstart "" "desktop\\electron.exe" %*\r\n')
}else{
  const file=join(target,'Start')
  writeFileSync(file,'#!/bin/sh\ncd "$(dirname "$0")" || exit 1\nexec ./desktop/electron "$@"\n')
  chmodSync(file,0o755)
}
