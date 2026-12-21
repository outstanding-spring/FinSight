import test from 'node:test';
import assert from 'node:assert/strict';
import { recentQuarters, neededReports, buildQuarterHistory } from '../shared/quarterHistory.js';
import { assessBenchmark } from '../shared/benchmarkComparison.js';

test('recent quarters cross year boundaries',()=>{
  assert.deepEqual(recentQuarters('2026','11014'),[
    {year:2025,quarter:4},{year:2026,quarter:1},{year:2026,quarter:2},{year:2026,quarter:3},
  ]);
  assert.equal(neededReports(recentQuarters('2026','11014')).length,5);
});
const line=(account_nm,sj_div,current,previous,add,previousAdd)=>({
  account_nm,sj_div,thstrm_amount:String(current*100000000),frmtrm_amount:String(previous*100000000),
  ...(add==null?{}:{thstrm_add_amount:String(add*100000000),frmtrm_add_amount:String(previousAdd*100000000)}),
});
test('fourth quarter subtracts nine-month totals and uses opening balance',()=>{
  const annual={status:'000',list:[
    line('매출액','IS',1000,800),line('영업이익','IS',100,80),line('당기순이익','IS',80,60),
    line('자본총계','BS',200,150),line('자산총계','BS',400,300),
    line('영업활동현금흐름','CF',100,80,100,80),line('유형자산의취득','CF',20,10,20,10),
  ]};
  const q3={status:'000',list:[
    line('매출액','IS',250,200,750,600),line('영업이익','IS',25,20,75,60),
    line('당기순이익','IS',20,15,60,45),line('자본총계','BS',160,150),line('자산총계','BS',320,300),
    line('영업활동현금흐름','CF',75,60,75,60),line('유형자산의취득','CF',15,8,15,8),
  ]};
  const [q]=buildQuarterHistory([{year:2025,quarter:4}],{'2025:11011':annual,'2025:11014':q3});
  const value=key=>q.metrics.find(m=>m.key===key).value;
  assert.equal(value('revenueGrowth'),25);
  assert.equal(value('operatingMargin'),10);
  assert.equal(value('fcf'),20);
  assert.ok(Math.abs(value('roe')-20/180*100)<1e-8);
});
test('missing reports remain gaps',()=>{
  const [q]=buildQuarterHistory([{year:2025,quarter:4}],{});
  assert.equal(q.available,false);
  assert.deepEqual(q.metrics,[]);
});
test('benchmarks respect direction and exclude financial companies',()=>{
  const benchmark={metrics:{debtRatio:{value:116.2,direction:'lower'}}};
  assert.equal(assessBenchmark({key:'debtRatio',value:80},benchmark,'221',100).state,'positive');
  assert.equal(assessBenchmark({key:'debtRatio',value:150},benchmark,'221',100).state,'negative');
  assert.equal(assessBenchmark({key:'debtRatio',value:80},benchmark,'64992',100),null);
  assert.equal(assessBenchmark({key:'debtRatio',value:80},benchmark,'221',-100),null);
});
test('annual-only benchmarks are not applied to quarterly results',()=>{
  const benchmark={metrics:{roe:{value:6.39,direction:'higher',annualOnly:true}}};
  assert.equal(assessBenchmark({key:'roe',value:8},benchmark,'221',100,'quarter'),null);
  assert.equal(assessBenchmark({key:'roe',value:8},benchmark,'221',100,'annual').state,'positive');
});
