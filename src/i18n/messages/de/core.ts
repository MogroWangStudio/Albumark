// de · core
const messages: Record<string, string> = {
  // 导出面板
  "导出": "Exportieren",
  "导出范围": "Exportumfang",
  "已选 {0} / {1} 张": "{0} / {1} ausgewählt",
  "共 {0} 张": "Insgesamt {0} Fotos",
  "全部照片": "Alle Fotos",
  "自选": "Auswahl",
  "全部选择": "Alle auswählen",
  "取消全选": "Auswahl aufheben",
  "多个框选…": "Rahmenauswahl…",
  "尚未选择照片，点击上方缩略图勾选要导出的图片。":
    "Noch keine Fotos ausgewählt. Klicken Sie oben auf die Miniaturen, um die Fotos für den Export zu markieren.",
  "图像格式": "Bildformat",
  "JPG（体积小）": "JPG (kleiner)",
  "PNG（无损）": "PNG (verlustfrei)",
  "图像质量": "Bildqualität",
  "保留 EXIF 元数据": "EXIF-Metadaten behalten",
  "图像长边像素": "Lange Kante (Pixel)",
  "原图": "Original",
  "自定义": "Benutzerdefiniert",
  "文件名模板": "Dateinamen-Vorlage",
  // 文件名令牌
  "机型": "Kameramodell",
  "镜头": "Objektiv",
  "光圈": "Blende",
  "快门": "Verschlusszeit",
  "感光度": "ISO-Wert",
  "焦距": "Brennweite",
  "等效焦距": "Äquivalente Brennweite",
  "拍摄日期": "Aufnahmedatum",
  "作者": "Autor",
  "文件名": "Dateiname",
  "导出方式": "Exportart",
  "选择一个文件夹，照片逐张写入其中。":
    "Wählen Sie einen Ordner; die Fotos werden einzeln hineingeschrieben.",
  "照片逐张写入公共 Documents/Albumark/ 下的按时间命名的文件夹。":
    "Die Fotos werden einzeln in einen nach Zeit benannten Ordner unter dem öffentlichen Documents/Albumark/ geschrieben.",
  "导出完成后打开系统分享面板，选择应用直接发送，不在公共目录留副本。":
    "Nach dem Export öffnet sich das Teilen-Menü des Systems – senden Sie direkt, ohne eine Kopie in öffentlichen Ordnern zu hinterlassen.",
  "预计大小": "Geschätzte Größe",
  "估算中…": "Wird geschätzt…",
  "约 {0}": "Ca. {0}",
  "开始导出": "Export starten",
  "已导出 {0} 张照片。": "{0} Fotos exportiert.",
  "已导出 {0} 张照片，{1} 张失败。": "{0} Fotos exportiert, {1} fehlgeschlagen.",
  "打开所在文件夹": "Im Ordner anzeigen",
  "完成": "Fertig",
  "ZIP 压缩包": "ZIP-Archiv",
  "文件夹（逐张写入）": "Ordner (einzeln)",
  "分享": "Teilen",

  // 框选弹窗
  "框选要导出的照片": "Fotos für den Export rahmen",
  "拖框批量选择，或按住 Shift 点击首尾连续选段；单张点击切换勾选。":
    "Ziehen Sie einen Rahmen für die Mehrfachauswahl oder klicken Sie mit Shift auf erstes und letztes Foto für einen Bereich; ein Klick schaltet ein einzelnes Foto um.",
  "已选 {0} / {1}": "{0} / {1} ausgewählt",
  "取消": "Abbrechen",
  "确定": "OK",

  // 工作项目 / 工作目录导出
  "导出工作目录": "Arbeitsordner exportieren",
  "导出工作项目": "Arbeitsprojekt exportieren",
  "「{0}」": "„{0}“",
  "个文件": "Dateien",
  "正在统计文件…": "Dateien werden gezählt…",
  "导出格式": "Exportformat",
  "文件夹": "Ordner",
  "确认后选择保存位置，打包为 ZIP 压缩包。":
    "Nach der Bestätigung wählen Sie den Speicherort; alles wird als ZIP-Archiv gepackt.",
  "确认后选择导出位置，文件夹原样复制。":
    "Nach der Bestätigung wählen Sie den Exportort; der Ordner wird unverändert kopiert.",
  "将写入公共 Documents/Albumark/ 下按名称与时间命名的位置。":
    "Wird unter dem öffentlichen Documents/Albumark/ an einem nach Name und Zeit benannten Ort geschrieben.",
  "导出内容为原样备份，含项目清单，解压到工作目录即可重新识别打开。":
    "Der Export ist eine unveränderte Sicherung inklusive Projektliste; entpacken Sie ihn in einen Arbeitsordner, damit er wieder erkannt und geöffnet wird.",
  "导出失败：{0}": "Export fehlgeschlagen: {0}",
  "正在导出「{0}」…": "„{0}“ wird exportiert…",
  "{0} / {1} 个文件": "{0} / {1} Dateien",
  "已导出「{0}」": "„{0}“ exportiert",
  "选择导出位置": "Exportort wählen",
  "目标位置已有同名文件夹，换一个位置或重命名后再导出":
    "Am Ziel existiert bereits ein Ordner mit diesem Namen. Wählen Sie einen anderen Ort oder benennen Sie ihn um.",

  // 导入照片预览
  "导入照片": "Fotos importieren",
  "已选择 {0} 张照片": "{0} Fotos ausgewählt",
  "照片入库方式": "Importart",
  "复制原文件": "Originaldateien kopieren",
  "链接源文件": "Quelldateien verknüpfen",
  "导入": "Importieren",

  // 工作项目导入
  "导入工作项目": "Arbeitsprojekt importieren",
  "从导出的备份导入一个工作项目到当前工作目录——ZIP 压缩包或项目文件夹（含 albumark.json 清单）均可识别。":
    "Importiert ein Arbeitsprojekt aus einer exportierten Sicherung in den aktuellen Arbeitsordner – ZIP-Archive und Projektordner (mit albumark.json) werden erkannt.",
  "选择 ZIP 文件…": "ZIP-Datei wählen…",
  "选择项目文件夹…": "Projektordner wählen…",
  "导入失败：{0}": "Import fehlgeschlagen: {0}",
  "关闭": "Schließen",
  "正在导入…": "Wird importiert…",
  "已导入 {0} 个文件": "{0} Dateien importiert",
  "已导入 {0} 个工作项目": "{0} Arbeitsprojekte importiert",
  "已导入「{0}」": "„{0}“ importiert",
  "{0} 张照片 · 已加入当前工作目录的项目列表":
    "{0} Fotos · Zur Projektliste im aktuellen Arbeitsordner hinzugefügt",
  "复制文件夹…": "Ordner wird kopiert…",
  "选择工作项目文件夹": "Arbeitsprojekt-Ordner wählen",

  // 链接导入
  "从链接导入照片": "Fotos aus Links importieren",
  "导入中…": "Wird importiert…",
  "开始导入": "Import starten",
  "已导入 {0} 张": "{0} importiert",

  // 空状态问候
  "夜深了": "Es ist spät",
  "早上好": "Guten Morgen",
  "中午好": "Guten Tag",
  "下午好": "Guten Tag",
  "晚上好": "Guten Abend",
  "选择或拖入照片，开始今天的辑录。":
    "Wählen Sie Fotos aus oder ziehen Sie sie hinein und starten Sie die heutige Sichtung.",
  "选择照片": "Fotos wählen",
  "导入链接": "Links importieren",

  // 失联重定位
  "重新定位源文件": "Quelldateien neu verknüpfen",
  "按文件名在所选文件夹中匹配到 {0} / {1} 张失联照片，识别码一致的已默认勾选":
    "Im gewählten Ordner wurden {0} / {1} fehlende Fotos über den Dateinamen gefunden; Fotos mit passendem Prüfcode sind vorab markiert.",
  "识别码一致": "Prüfcode stimmt",
  "内容不符": "Inhalt weicht ab",
  "文件夹里没有同名文件": "Keine Datei mit gleichem Namen in diesem Ordner",
  "未找到": "Nicht gefunden",
  "重新定位": "Neu verknüpfen",

  // 字体选择
  "选择字体": "Schriftart wählen",
  "搜索字体": "Schriftarten suchen",
  "搜索字体，回车应用输入的名称": "Schriftarten suchen; Enter übernimmt den eingegebenen Namen",
  "按语言分类": "Nach Sprache gruppieren",
  "全部": "Alle",
  "中文": "Chinesisch",
  "西文": "Lateinisch",
  "日文": "Japanisch",
  "韩文": "Koreanisch",
  "等宽": "Monospace",
  "其他": "Sonstige",
  "系统字体": "Systemschriftarten",
  "正在读取系统字体…": "Systemschriftarten werden geladen…",
  "没有匹配的字体，回车可应用输入的名称。":
    "Keine passende Schriftart; Enter übernimmt den eingegebenen Namen.",
  "浏览器未授权读取系统字体，列表为常用字体清单；可直接键入字体名称后回车。":
    "Der Browser erlaubt keinen Zugriff auf Systemschriftarten; die Liste zeigt gängige Schriftarten. Sie können den Namen direkt eingeben und Enter drücken.",
  "已使用字体「{0}」": "Schriftart „{0}“ wird verwendet",

  // stores: export / images
  "没有选择要导出的照片": "Keine Fotos für den Export ausgewählt",
  "浏览器版本仅支持导出 ZIP，已自动切换":
    "Die Browserversion unterstützt nur ZIP-Export; automatisch umgestellt",
  "没有照片导出成功": "Kein Foto wurde erfolgreich exportiert",
  "已导出 {0} 张照片": "{0} Fotos exportiert",
  "分享失败，请重试": "Teilen fehlgeschlagen – bitte erneut versuchen",
  "{0}：{1}": "{0}: {1}",
  "这批照片都没有 EXIF 拍摄信息，相关令牌会留空":
    "Keines dieser Fotos hat EXIF-Aufnahmedaten; die zugehörigen Tokens bleiben leer",
  "有 {0} 张照片缺少 EXIF 拍摄信息，相关令牌会留空":
    "Bei {0} Fotos fehlen EXIF-Aufnahmedaten; die zugehörigen Tokens bleiben leer",
  "仅支持 JPG/PNG 图片链接": "Nur JPG/PNG-Bildlinks werden unterstützt",
}

export default messages
