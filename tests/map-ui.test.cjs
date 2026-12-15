const assert=require('node:assert/strict');const State=require('../static/map-ui.js');
const s=new State();assert.equal(s.open('weather'),false);assert.equal(s.active,null);
s.selectLocation([-106.4,39.5]);s.open('detail');const detailVersion=s.version;assert.equal(s.hasDetail,true);
s.open('weather');assert.equal(s.active,'weather');assert.equal(s.hasDetail,true,'Weather keeps the selected place available');
s.switchTo('tools');assert.equal(s.active,'tools');assert.equal(s.hasDetail,true);s.switchTo('detail');assert.equal(s.active,'detail');
s.selectLocation([-106.5,39.6]);assert.equal(s.active,null,'Changing location cannot leave stale place details open');assert.equal(s.hasDetail,false);assert.ok(s.version>detailVersion);assert.equal(s.switchTo('detail'),false);
s.open('weather');s.close();assert.equal(s.active,null);assert.equal(s.hasDetail,false);assert.equal(s.locationKey,'-106.50000,39.60000','Closing retains the selected weather location');
s.open('tools');s.close();assert.equal(s.active,null);console.log('Inspector exclusivity, context switching, stale selection and dismissal checks passed.');

s.selectLocation([-106,39]);s.open('detail');const v=s.version;s.close({keepContext:true});assert.equal(s.active,null);assert.equal(s.hasDetail,true);assert.equal(s.version,v);assert.equal(s.switchTo('detail'),true,'A dismissed inspector retains the selected place');
