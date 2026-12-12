// Invoke with the team's Playwright browser and a local test server.
// Chromium requires the test switches --use-fake-device-for-media-stream
// and --use-fake-ui-for-media-stream. No real microphone or external site.
import assert from 'node:assert/strict';
import {decodeQrSvg} from '../qr-decode.js';

export async function testAdeste(browser, origin){
  const errors=[];
  const open=async width=>{
    const p=await browser.newPage({viewport:{width,height:780}});
    p.setDefaultTimeout(9000);
    p.on('pageerror',err=>errors.push(err.message));
    // Keep the suite useful in June. Date.now and the server clock should still match.
    await p.addInitScript(()=>{
      const Native=Date;
      window.Date=class extends Native{
        constructor(...args){ super(...(args.length?args:[2026,11,15,12])) }
      };
    });
    return p;
  };
  const host=await open(390);
  const guest=await open(320);
  const route=await open(375);
  const url=origin+'/adeste/index.html';
  try{
    await host.goto(origin);
    await host.goto(url);
    await host.waitForFunction(()=>document.querySelector('#offline').textContent.includes('offline.'));
    await host.click('#book > summary');
    await host.click('#bookAll');
    await host.click('#bookPreview > summary');
    assert.equal(await host.locator('#paper section').count(),8);
    assert.ok((await host.pdf({format:'A4'})).length>5000);
    await host.click('#book > summary');
    await host.click('#card > summary');
    await host.fill('#wish','Życzymy Wam pokoju Chrystusa!');
    const [image]=await Promise.all([host.waitForEvent('download'),host.click('#save')]);
    assert.match(image.suggestedFilename(),/\.png$/i);
    await host.click('#card > summary');
    await host.click('#create');
    await host.waitForSelector('#qr svg');
    const invite=decodeQrSvg(await host.innerHTML('#qr'));
    assert.equal(invite.split('#')[0],url);
    assert.match(new URL(invite).hash,/^#[\w-]{24}$/);
    await guest.goto(invite);
    await guest.waitForSelector('#waiting');
    await host.click('#ready');
    await host.click('#collection > summary');
    await host.click('#collect');
    await host.locator('#results button').first().click();
    await guest.waitForSelector('#sing');
    assert.equal(await guest.innerText('#verse'),await host.innerText('#verse'));
    await host.click('#return');
    await host.click('#collection > summary');
    await host.click('#map > summary');
    await host.click('#middle');
    await host.click('#poland');
    await host.locator('#plMap').click({position:{x:150,y:159}});
    assert.match(await host.innerText('#preview'),/Pole/);
    await host.click('#publish');
    await host.waitForSelector('#publish:disabled');
    await host.click('#map > summary');
    await host.click('#songs button:has-text("Adeste")');
    await guest.waitForSelector('#verse:has-text("Adeste")');
    await guest.click('#translation summary');
    await guest.selectOption('#lang','it');
    assert.match(await guest.innerText('#meaning'),/Betlemme/);
    await host.click('#next');
    await guest.waitForSelector('#verse:has-text("Pro nobis")');
    await guest.click('#propose summary');
    await guest.fill('#newVerse','Rodzinna zwrotka');
    await guest.click('#sendChange');
    await host.click('#incoming summary');
    assert.ok(!(await host.innerText('#verse')).includes('Rodzinna zwrotka'));
    await host.click('#accept');
    await guest.waitForSelector('#verse:has-text("Rodzinna zwrotka")');
    await host.click('#return');
    await host.click('#songs button:has-text("Cicha noc")');
    await host.click('#play');
    await guest.waitForSelector('#num:has-text("Zaczynamy")');
    await guest.waitForSelector('.lit');
    await host.reload();
    await host.click('#resume');
    await host.waitForSelector('.lit');
    host.once('dialog',dialog=>dialog.accept());
    await host.click('#end');
    await guest.waitForSelector('#echo');
    await host.click('#back');
    await host.click('#memory > summary');
    await host.locator('#memory input[type=checkbox]').first().check();
    await host.locator('#memory .memory-create button').first().click();
    await host.waitForSelector('#memory-bar button');
    await host.waitForTimeout(800);
    await host.click('#memory-bar button');
    await host.click('#memory .memory-take .primary');
    await host.waitForSelector('.memory-list audio');
    await host.context().setOffline(true);
    await host.reload();
    await host.click('#songs button:has-text("Cicha noc")');
    assert.match(await host.innerText('#verse'),/Cicha noc/);
    await host.click('#return');
    await host.click('#collection > summary');
    await host.waitForSelector('#results button');
    await host.click('#memory > summary');
    await host.waitForSelector('.memory-list audio');

    await route.goto(origin+'/adeste/orszak/index.html');
    await route.waitForSelector('#storage:has-text("Pięć")');
    const cue=Buffer.alloc(48);
    cue[0]=1; cue[1]=33; cue[2]=1; cue[4]=1;
    cue.writeDoubleLE(Date.now()+2200,8);
    cue[20]=112; cue[21]=100;
    await route.route('**/cue.bin',r=>r.fulfill({body:cue}));
    await route.click('#online');
    await route.waitForSelector('.lit');
    await route.context().setOffline(true);
    await route.reload();
    await route.locator('#titles button').first().click();
    assert.match(await route.innerText('#words'),/Cicha noc/);
    assert.deepEqual(errors,[]);
  }finally{
    await Promise.all([guest,host,route].map(p=>p.context().close()));
  }
}
