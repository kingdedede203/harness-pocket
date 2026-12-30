// Run from this repository with the pinned upstream checkout as argument.
import {createRequire} from 'node:module'
import {resolve} from 'node:path'
import {readFileSync,writeFileSync} from 'node:fs'
const sharp=createRequire(resolve(process.argv[2]||'upstream','package.json'))('sharp')
const svg=readFileSync('brand/icon.svg','utf8')
const icon=svg.replace('<path fill="url(#ink)" d="M0 0h1024v1024H0z"/>','<rect width="1024" height="1024" rx="226" fill="url(#ink)"/>')
await sharp(Buffer.from(svg)).removeAlpha().png().toFile('ios/Assets.xcassets/AppIcon.appiconset/Icon.png')
const png=size=>sharp(Buffer.from(icon)).resize(size).png().toBuffer()
writeFileSync('web/icon.png',await png(512))
const sizes=[16,24,32,48,64,128,256]
const images=await Promise.all(sizes.map(png))
const header=Buffer.alloc(6+16*images.length)
header[2]=1
header[4]=images.length
let offset=header.length
images.forEach((image,i)=>{
  const p=6+16*i
  header[p]=header[p+1]=sizes[i]%256
  header[p+4]=1
  header[p+6]=32
  header.writeUInt32LE(image.length,p+8)
  header.writeUInt32LE(offset,p+12)
  offset+=image.length
})
writeFileSync('web/icon.ico',Buffer.concat([header,...images]))
const banner=`<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="540" viewBox="0 0 1920 540">
<rect width="1920" height="540" rx="40" fill="#fff4e2"/>
<g fill="none" stroke="#edb79f" stroke-width="3">
<circle cx="1980" cy="412" r="420"/><circle cx="1980" cy="412" r="338"/><circle cx="1980" cy="412" r="256"/>
</g>
<circle cx="1652" cy="150" r="24" fill="#f66657"/>
<circle cx="1740" cy="501" r="34" fill="#fff4e2" stroke="#79619f" stroke-width="12"/>
<g transform="translate(120,100) scale(.33203125)">${icon.slice(icon.indexOf('<defs>'),icon.indexOf('</svg>'))}</g>
<text x="548" y="276" font-family="Liberation Serif" font-size="145" font-weight="bold" letter-spacing="-5" fill="#291f40">Harness Pocket</text>
<text x="555" y="362" font-family="Lato" font-size="44" fill="#584966">Start a lesson on your PC. Pick it up on your iPad.</text>
</svg>`
await sharp(Buffer.from(banner)).png().toFile('brand/banner.png')
