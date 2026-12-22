'use strict';
// Load before catalog.cjs in suites reading the bundled water fixtures.
// Multiple processes in the parallel tests still share their own test DB.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const folder=fs.mkdtempSync(path.join(os.tmpdir(),'tide-fixture-'));
process.env.TIDE_STATE=folder;
require('node:test').after(()=>fs.rmSync(folder,{recursive:true,force:true,maxRetries:3}));
