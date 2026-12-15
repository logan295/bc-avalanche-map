const assert=require('node:assert/strict');const{compactPagePlan}=require('../static/compact-views.js');
assert.deepEqual(compactPagePlan([50,60,70,80],120),[[0,1],[2],[3]]);
assert.deepEqual(compactPagePlan([180,20],100),[[0],[1]],'Large item remains accessible on its own page');
assert.deepEqual(compactPagePlan([],100),[[]]);assert.deepEqual(compactPagePlan([20,20,20],60),[[0,1,2]]);
console.log('Measured click pages preserve every item in order across narrow budgets.');
