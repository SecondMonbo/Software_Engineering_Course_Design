/*!
 * 试卷打印与批量导出工具：浏览器与 Node 共用，不依赖第三方库。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.FQ_EXPORT = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function normalizeOptions(options) {
    options = options || {};
    return {
      columns: Math.min(4, Math.max(2, Math.round(Number(options.columns) || 3))),
      fontSize: Math.min(24, Math.max(12, Math.round(Number(options.fontSize) || 16))),
      includeAnswers: options.includeAnswers !== false
    };
  }

  function buildPrintDocument(sheets, options) {
    if (!Array.isArray(sheets) || !sheets.length) {
      throw new Error('至少需要一套题目才能生成打印文档');
    }

    var config = normalizeOptions(options);
    var pages = sheets.map(function (sheet, sheetIndex) {
      if (!sheet || !Array.isArray(sheet.questions) || !sheet.questions.length) {
        throw new Error('第 ' + (sheetIndex + 1) + ' 套没有可打印的题目');
      }

      var questions = sheet.questions.map(function (question, index) {
        var display = escapeHtml(question.display).replace(/□/g, '<span class="blank"></span>');
        return '<li><span class="number">' + escapeHtml(question.index || index + 1) +
          '.</span><span class="expression">' + display + '</span></li>';
      }).join('');
      var maxValue = escapeHtml(sheet.params && sheet.params.maxValue || '');
      var seed = escapeHtml(sheet.seed);
      var title = '二年级四则运算练习';
      var questionPage = '<section class="sheet' + (sheetIndex ? ' sheet--next' : '') + '">' +
        '<header><h1>' + title + '</h1><p>' + maxValue + ' 以内加减 · 表内乘除　种子：' + seed + '</p>' +
        '<p>姓名 ____________　日期 ____________　用时 ____________</p></header>' +
        '<ol class="questions">' + questions + '</ol></section>';

      if (!config.includeAnswers) return questionPage;
      var answers = sheet.questions.map(function (question, index) {
        return '<li><span class="number">' + escapeHtml(question.index || index + 1) +
          '.</span> ' + escapeHtml(question.answer) + '</li>';
      }).join('');
      return questionPage + '<section class="answer-page"><header><h1>参考答案</h1>' +
        '<p>' + title + ' · 第 ' + (sheetIndex + 1) + ' 套</p></header>' +
        '<ol class="answers">' + answers + '</ol></section>';
    }).join('');

    return '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">' +
      '<meta name="viewport" content="width=device-width, initial-scale=1">' +
      '<title>四则运算练习试卷</title><style>' +
      '*{box-sizing:border-box}body{margin:0;color:#222;font-family:"Microsoft YaHei",sans-serif}' +
      '.sheet,.answer-page{padding:10mm 0}.sheet--next,.answer-page{break-before:page;page-break-before:always}' +
      'header{margin-bottom:8mm;border-bottom:1px solid #999;padding-bottom:4mm}' +
      'h1{margin:0 0 3mm;font-size:20pt}header p{margin:2mm 0;font-size:10pt}' +
      '.questions,.answers{display:grid;grid-template-columns:repeat(' + config.columns + ',minmax(0,1fr));' +
      'column-gap:8mm;row-gap:4mm;margin:0;padding:0;list-style:none}' +
      '.questions li,.answers li{display:flex;align-items:baseline;gap:2mm;min-width:0;' +
      'break-inside:avoid;page-break-inside:avoid;font-size:' + config.fontSize + 'pt;line-height:1.9}' +
      '.number{flex:0 0 8mm;color:#666;text-align:right;font-size:10pt}' +
      '.expression{min-width:0;overflow-wrap:anywhere}.blank{display:inline-block;width:12mm;height:1em;' +
      'vertical-align:baseline;border-bottom:1.2px solid #222}' +
      '@page{size:A4;margin:15mm}' +
      '@media screen{body{max-width:210mm;margin:12px auto;padding:15mm;background:#f3f4f6}' +
      '.sheet,.answer-page{min-height:267mm;margin-bottom:12px;padding:12mm;background:white;' +
      'box-shadow:0 2px 12px #0002}}' +
      '</style></head><body>' + pages + '</body></html>';
  }

  function encode(value) {
    return new TextEncoder().encode(String(value));
  }

  function write16(bytes, value) {
    bytes.push(value & 255, (value >>> 8) & 255);
  }

  function write32(bytes, value) {
    bytes.push(value & 255, (value >>> 8) & 255, (value >>> 16) & 255, (value >>> 24) & 255);
  }

  function crc32(bytes) {
    var crc = 0xffffffff;
    for (var i = 0; i < bytes.length; i++) {
      crc ^= bytes[i];
      for (var bit = 0; bit < 8; bit++) {
        crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
      }
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  function concatenate(chunks) {
    var length = chunks.reduce(function (sum, chunk) { return sum + chunk.length; }, 0);
    var result = new Uint8Array(length);
    var offset = 0;
    chunks.forEach(function (chunk) {
      result.set(chunk, offset);
      offset += chunk.length;
    });
    return result;
  }

  function buildZip(files) {
    if (!Array.isArray(files) || !files.length || files.length > 65535) {
      throw new Error('ZIP 文件数量必须在 1 到 65535 之间');
    }

    var date = new Date();
    var dosTime = (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2);
    var dosDate = ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
    var localChunks = [];
    var centralChunks = [];
    var localOffset = 0;

    files.forEach(function (file) {
      if (!file || typeof file.name !== 'string' || !file.name || typeof file.content !== 'string') {
        throw new Error('ZIP 文件必须包含非空文件名和文本内容');
      }
      var name = encode(file.name);
      var content = encode(file.content);
      if (name.length > 65535 || content.length > 0xffffffff || localOffset > 0xffffffff) {
        throw new Error('ZIP 文件超出当前浏览器支持的大小');
      }
      var checksum = crc32(content);
      var local = [];
      write32(local, 0x04034b50);
      write16(local, 20);
      write16(local, 0x0800);
      write16(local, 0);
      write16(local, dosTime);
      write16(local, dosDate);
      write32(local, checksum);
      write32(local, content.length);
      write32(local, content.length);
      write16(local, name.length);
      write16(local, 0);
      localChunks.push(Uint8Array.from(local), name, content);

      var central = [];
      write32(central, 0x02014b50);
      write16(central, 20);
      write16(central, 20);
      write16(central, 0x0800);
      write16(central, 0);
      write16(central, dosTime);
      write16(central, dosDate);
      write32(central, checksum);
      write32(central, content.length);
      write32(central, content.length);
      write16(central, name.length);
      write16(central, 0);
      write16(central, 0);
      write16(central, 0);
      write16(central, 0);
      write32(central, 0);
      write32(central, localOffset);
      centralChunks.push(Uint8Array.from(central), name);
      localOffset += 30 + name.length + content.length;
    });

    var centralDirectory = concatenate(centralChunks);
    var end = [];
    write32(end, 0x06054b50);
    write16(end, 0);
    write16(end, 0);
    write16(end, files.length);
    write16(end, files.length);
    write32(end, centralDirectory.length);
    write32(end, localOffset);
    write16(end, 0);
    return concatenate(localChunks.concat([centralDirectory, Uint8Array.from(end)]));
  }

  return {
    buildPrintDocument: buildPrintDocument,
    buildZip: buildZip
  };
});
