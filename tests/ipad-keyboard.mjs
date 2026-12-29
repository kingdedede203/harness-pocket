// Exercise the web layout when UIKit reduces the WebKit container height.
// The physical keyboard and native text focus are verified separately.
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'
const {webkit}=createRequire(resolve(process.env.LH_WEBKIT,'package.json'))('playwright')
const browser=await webkit.launch()
try{
  const page=await browser.newPage({viewport:{width:1180,height:820},hasTouch:true})
  await page.addInitScript({path:fileURLToPath(new URL('./ipad-smoke.js',import.meta.url))})
  await page.goto(new URL('../ios/Offline/index.html',import.meta.url).href)
  await page.selectOption('#provider','xai-subscription')
  await page.click('#login')
  await page.click('#save')
  const sidebar=page.locator('[data-lh-panel=sidebar][aria-hidden=false]')
  const composer=page.locator('[data-testid=composer] [contenteditable=true]').first()
  const shell=page.locator('.lh-ipad-shell')
  await composer.focus()
  const original=await sidebar.boundingBox()
  assert.ok(original&&original.width>0)
  await page.setViewportSize({width:1180,height:470})
  await page.waitForFunction(()=>document.querySelector('.lh-ipad-shell')?.clientHeight===470)
  async function check(){
    const [panel,field,frame]=await Promise.all([sidebar.boundingBox(),composer.boundingBox(),shell.boundingBox()])
    assert.ok(panel&&field&&frame,'The editor and sidebar should both remain laid out')
    assert.equal(panel.x,original.x)
    assert.equal(panel.y,original.y)
    assert.equal(panel.width,original.width)
    assert.ok(field.y>=frame.y&&field.y+field.height<=frame.y+frame.height+1,'Editor must fit above the keyboard')
  }
  await check()
  await page.keyboard.type('Keyboard geometry test')
  await check()
  assert.equal(await composer.textContent(),'Keyboard geometry test')
  await composer.blur()
  await page.setViewportSize({width:1180,height:820})
  await page.waitForFunction(()=>document.querySelector('.lh-ipad-shell')?.clientHeight===820)
  await check()
  console.log('PASS sidebar and composer remain visible through focus, typing and viewport restoration')
}finally{await browser.close()}
