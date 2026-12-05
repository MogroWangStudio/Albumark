#!/usr/bin/env node
/**
 * 从 CHANGELOG 提取某个版本的发布说明，并把「手工折行」重排成每条一行。
 *
 * 为什么需要它：CHANGELOG 是按约 60 个字宽手工折行的（便于在编辑器里阅读），
 * 但 GitHub Release 会把段落里的换行原样渲染成硬换行——发布页上每条说明都被
 * 切成几行、还带着折行留下的缩进，读起来支离破碎。把同一段落 / 同一条目里
 * 的折行合并回一行再交给 `gh release`，发布页与更新弹窗都能正常自动换行。
 *
 * 用法：
 *   node scripts/release-notes.mjs --version 2.0.0            # 输出到 stdout
 *   node scripts/release-notes.mjs --version 2.0.0 --out f.md # 写入文件
 *   node scripts/release-notes.mjs --version 2.0.0 --check    # 只校验版本段存在
 *
 * 退出码：0 成功；1 缺少该版本段（--check 用它做发布前校验）；2 参数错误。
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

/** 解析命令行参数：只认这几个开关，其它一律按用法错误处理 */
function parseArgs(argv) {
  const opts = { version: '', changelog: resolve(ROOT, 'CHANGELOG.md'), out: '', check: false }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--check') opts.check = true
    else if (arg === '--version') opts.version = argv[++i] ?? ''
    else if (arg === '--changelog') opts.changelog = resolve(argv[++i] ?? '')
    else if (arg === '--out') opts.out = resolve(argv[++i] ?? '')
    else if (arg === '--help' || arg === '-h') {
      process.stdout.write('用法：node scripts/release-notes.mjs --version <x.y.z> [--out <file>] [--check]\n')
      process.exit(0)
    } else {
      process.stderr.write(`未知参数：${arg}\n`)
      process.exit(2)
    }
  }
  if (!opts.version) {
    process.stderr.write('缺少 --version\n')
    process.exit(2)
  }
  return opts
}

/** 取某个版本段的行（不含版本标题本身），到下一个 `## [` 为止 */
function sectionFor(text, version) {
  const lines = text.split(/\r?\n/)
  const head = `## [${version}]`
  const start = lines.findIndex((line) => line.startsWith(head))
  if (start < 0) return null
  let end = lines.length
  for (let i = start + 1; i < lines.length; i++) {
    if (lines[i].startsWith('## [')) {
      end = i
      break
    }
  }
  return lines.slice(start + 1, end)
}

/** 中文标点与全角符号：它出现在折行边界的一侧时，两侧直接相连 */
const WIDE_PUNCT =
  /[\u2010-\u201f\u2026\u3000-\u303f\u00b7\uff01-\uff20\uff3b-\uff40\uff5b-\uff65]/
/** 中日韩文字（含假名、谚文）：两侧都是文字时不加空格 */
const WIDE_CHAR = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uac00-\ud7af]/
/** 行尾是这些字符时直接接上（开引号 / 开括号后面不该有空格） */
const OPEN_TAIL = /[([{“‘「『（《【]/
/** 行首是这些字符时直接接上（收尾标点前面不该有空格） */
const CLOSE_HEAD = /[)\]}>”’」』）》%、。，；：！？]/
/** 行尾是 Markdown 行内标记：`**粗体**` 后面紧跟正文不空 */
const MARK_TAIL = /[`*_]/

/**
 * 拼接折行的两段。
 *
 * 折行点由手写换行决定，可能落在中文句中、也可能是「中文 ↔ 西文 / 数字」
 * 的边界（`0.9GB` 与「降到」之间原文本来就有空格）。规则：中文标点一侧
 * 直接相连，两侧都是中文文字也直接相连，其余情况补一个空格——中文排版里
 * 中英文之间本来就留空隙，而「静默400ms」「标题+编号」这种粘连正是漏了
 * 这一步。
 */
function joinText(left, right) {
  if (!left) return right
  const a = left[left.length - 1]
  const b = right[0]
  if (OPEN_TAIL.test(a) || CLOSE_HEAD.test(b)) return left + right
  // 中文标点贴在任一侧：`…水印**、` + `**有背景…` 这类折行不该出现空格
  if (WIDE_PUNCT.test(a) || WIDE_PUNCT.test(b)) return left + right
  if (MARK_TAIL.test(a) && WIDE_CHAR.test(b)) return left + right
  if (WIDE_CHAR.test(a) && WIDE_CHAR.test(b)) return left + right
  return `${left} ${right}`
}

/** 缩进归一：原文件的嵌套层级按 2 空格写，这里把制表符与奇数空格一并抹平 */
function normalizeIndent(lead) {
  const width = lead.replace(/\t/g, '  ').length
  return '  '.repeat(Math.max(0, Math.round(width / 2)))
}

/**
 * 重排：空白行断段、标题独立成行、列表项各自成行，其余行作为上一段 /
 * 上一条的续行合并进去。
 */
function reflow(lines) {
  const out = []
  let block = null
  const push = () => {
    if (block !== null) {
      out.push(block)
      block = null
    }
  }
  for (const raw of lines) {
    const line = raw.replace(/\s+$/, '')
    const trimmed = line.trim()
    if (!trimmed) {
      push()
      out.push('')
      continue
    }
    if (/^#{1,6}\s+/.test(trimmed)) {
      push()
      out.push(trimmed)
      continue
    }
    // 列表项：- / * / + / • 与 1. 1) 都认，标记归一成 `- `（编号由渲染层重排）
    const item = line.match(/^(\s*)[-*+•]\s+(.*)$/)
    if (item) {
      push()
      block = `${normalizeIndent(item[1])}- ${item[2].trim()}`
      continue
    }
    if (/^\s*(?:[-*_]\s*){3,}$/.test(line)) {
      push()
      continue
    }
    block = block === null ? trimmed : joinText(block, trimmed)
  }
  push()
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim()
}

const opts = parseArgs(process.argv.slice(2))
let source
try {
  source = readFileSync(opts.changelog, 'utf8')
} catch {
  process.stderr.write(`读不到 CHANGELOG：${opts.changelog}\n`)
  process.exit(1)
}

const section = sectionFor(source, opts.version)
if (!section) {
  process.stderr.write(`CHANGELOG 缺少 "## [${opts.version}]" 版本段\n`)
  process.exit(1)
}

const notes = reflow(section)
if (opts.check) {
  if (!notes) {
    process.stderr.write(`CHANGELOG 的 "## [${opts.version}]" 段是空的\n`)
    process.exit(1)
  }
  process.stdout.write(`CHANGELOG 已包含 ${opts.version} 的发布说明（${notes.split('\n').length} 行）\n`)
  process.exit(0)
}

if (!notes) {
  process.stderr.write(`CHANGELOG 的 "## [${opts.version}]" 段是空的\n`)
  process.exit(1)
}

if (opts.out) {
  writeFileSync(opts.out, `${notes}\n`)
  process.stdout.write(`已写出 ${opts.out}（${notes.split('\n').length} 行）\n`)
} else {
  process.stdout.write(`${notes}\n`)
}
