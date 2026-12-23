// Writes samples/paysim_sample.csv in the public PaySim column format (synthetic, seed 4242) to demo the CSV loader.
global.window = global; const fs = require('fs'), path = require('path'), vm = require('vm');
['data'].forEach((f) => vm.runInThisContext(fs.readFileSync(path.join(__dirname, '../js', f + '.js'), 'utf8')));
const d = FT.generate(4242), name = (id) => (/^A\d/.test(id) ? 'C' + id.slice(1) : id[0] === 'M' ? id : 'M' + Math.abs([...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7)));
const rows = ['step,type,amount,nameOrig,oldbalanceOrg,newbalanceOrig,nameDest,oldbalanceDest,newbalanceDest,isFraud,isFlaggedFraud'];
d.tx.forEach((t) => rows.push([t.step + 1, t.type, t.amount.toFixed(2), name(t.from), t.oldBal.toFixed(2), Math.max(0, t.oldBal - t.amount).toFixed(2), name(t.to), 0, 0, t.fraud, 0].join(',')));
fs.writeFileSync(path.join(__dirname, '../samples/paysim_sample.csv'), rows.join('\n'));
console.log('rows', rows.length - 1, 'fraud', d.tx.filter((t) => t.fraud).length);
