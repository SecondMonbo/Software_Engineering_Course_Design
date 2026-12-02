/*!
 * 打印文档与 ZIP 导出验证：node tools/verify-export.cjs
 */
'use strict';

const assert = require('node:assert/strict');
const exportsTool = require('../src/exports.js');

const sheet = {
  seed: 2468,
  params: { maxValue: 50 },
  questions: [
    { index: 1, display: '12 + □ = 20', answer: 8 },
    { index: 2, display: '<img src=x> + 1 = □', answer: 4 }
  ]
};

const printHtml = exportsTool.buildPrintDocument([sheet], {
  columns: 4,
  fontSize: 18,
  includeAnswers: true
});
assert.match(printHtml, /@page\{size:A4/);
assert.match(printHtml, /grid-template-columns:repeat\(4,/);
assert.match(printHtml, /font-size:18pt/);
assert.match(printHtml, /class="answer-page"/);
assert.match(printHtml, /12 \+ <span class="blank"><\/span> = 20/);
assert.match(printHtml, /&lt;img src=x&gt;/);
assert.doesNotMatch(printHtml, /<img src=x>/);

const withoutAnswers = exportsTool.buildPrintDocument([sheet], { includeAnswers: false });
assert.doesNotMatch(withoutAnswers, /class="answer-page"/);
assert.throws(() => exportsTool.buildPrintDocument([]), /至少需要一套题目/);

const fileContent = '题目：2 + 3 = 5';
const zip = Buffer.from(exportsTool.buildZip([
  { name: 'worksheet-01.html', content: fileContent },
  { name: 'worksheet-02.html', content: '答案：5' }
]));
assert.equal(zip.readUInt32LE(0), 0x04034b50);
assert.equal(zip.readUInt16LE(6) & 0x0800, 0x0800, 'ZIP 应标记 UTF-8 文件名');
const nameLength = zip.readUInt16LE(26);
const extraLength = zip.readUInt16LE(28);
const dataStart = 30 + nameLength + extraLength;
const dataLength = zip.readUInt32LE(18);
assert.equal(zip.subarray(dataStart, dataStart + dataLength).toString('utf8'), fileContent);
const endOffset = zip.length - 22;
assert.equal(zip.readUInt32LE(endOffset), 0x06054b50, '应有 ZIP 中央目录结束标记');
const entryCount = zip.readUInt16LE(endOffset + 10);
assert.equal(entryCount, 2, '归档应包含 2 个文件');
let centralOffset = zip.readUInt32LE(endOffset + 16);
const expectedFiles = [
  ['worksheet-01.html', fileContent],
  ['worksheet-02.html', '答案：5']
];
expectedFiles.forEach(([expectedName, expectedContent]) => {
  assert.equal(zip.readUInt32LE(centralOffset), 0x02014b50, '应有中央目录文件条目');
  const centralNameLength = zip.readUInt16LE(centralOffset + 28);
  const centralExtraLength = zip.readUInt16LE(centralOffset + 30);
  const centralCommentLength = zip.readUInt16LE(centralOffset + 32);
  const localHeaderOffset = zip.readUInt32LE(centralOffset + 42);
  const entryName = zip.subarray(centralOffset + 46, centralOffset + 46 + centralNameLength).toString('utf8');
  assert.equal(entryName, expectedName);
  assert.equal(zip.readUInt32LE(localHeaderOffset), 0x04034b50, '中央目录应指向对应本地文件头');
  const localNameLength = zip.readUInt16LE(localHeaderOffset + 26);
  const localExtraLength = zip.readUInt16LE(localHeaderOffset + 28);
  const localDataStart = localHeaderOffset + 30 + localNameLength + localExtraLength;
  const localDataLength = zip.readUInt32LE(localHeaderOffset + 18);
  assert.equal(zip.subarray(localDataStart, localDataStart + localDataLength).toString('utf8'), expectedContent);
  centralOffset += 46 + centralNameLength + centralExtraLength + centralCommentLength;
});

console.log('打印与 ZIP 导出验证通过 ✓');
