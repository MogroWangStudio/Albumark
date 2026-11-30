import app from './app'
import common from './common'
import core from './core'
import preview from './preview'
import settings from './settings'
import watermark from './watermark'
import workspace from './workspace'

/** zh-TW 詞條：依網域拆分，合併為一張扁平表（鍵=簡體中文原文） */
const messages: Record<string, string> = {
  ...app,
  ...common,
  ...core,
  ...preview,
  ...settings,
  ...watermark,
  ...workspace,
}

export default messages
