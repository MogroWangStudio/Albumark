// de · app
const messages: Record<string, string> = {
  // App.vue
  "已跳过 {0} 个非 JPG/PNG 文件": "{0} Dateien übersprungen (kein JPG/PNG)",
  "选择照片": "Fotos wählen",
  "适应窗口": "An Fenster anpassen",
  "实际大小 100%": "Originalgröße 100%",
  "收起操作面板": "Bedienfeld einklappen",
  "展开操作面板": "Bedienfeld ausklappen",
  "导入照片…": "Fotos importieren…",
  "套用预设「{0}」": "Voreinstellung „{0}“ anwenden",
  "已将「{0}」套用到这张照片": "„{0}“ auf dieses Foto angewendet",
  "设为当前照片": "Als aktuelles Foto festlegen",
  "重新定位源文件…": "Quelldatei neu verknüpfen…",
  "从项目中移除": "Aus dem Projekt entfernen",
  "定位原文件": "Originaldatei finden",
  "再侧滑一次退出应用": "Noch einmal zurückwischen, um die App zu beenden",
  "水印": "Wasserzeichen",
  "调节": "Anpassen",
  "裁剪": "Zuschneiden",
  "导出": "Exportieren",
  "收起面板": "Panel einklappen",
  "展开面板": "Panel ausklappen",

  // AppTitleBar.vue
  "水印工作室的草稿不进入撤销历史":
    "Entwürfe im Wasserzeichen-Studio landen nicht im Rückgängig-Verlauf",
  "撤销{0}（{1}Z）": "{0} rückgängig machen ({1}Z)",
  "没有可撤销的操作": "Nichts rückgängig zu machen",
  "重做{0}（{1}⇧Z）": "{0} wiederholen ({1}⇧Z)",
  "没有可重做的操作": "Nichts zu wiederholen",
  "本次会话": "Diese Sitzung",
  "工作区": "Arbeitsbereich",
  "撤销与重做": "Rückgängig und Wiederholen",
  "撤销": "Rückgängig",
  "重做": "Wiederholen",
  "主工具": "Hauptwerkzeuge",
  "导入图片": "Bilder importieren",
  "先进入工作区后才能导入": "Erst den Arbeitsbereich öffnen, dann importieren",
  "水印工作室": "Wasserzeichen-Studio",
  "设置": "Einstellungen",
  "第 5 张底片，往往是最好的一张": "Das fünfte Negativ ist oft das beste",
  "连点五次的手速，适合去按快门": "Diese Klickgeschwindigkeit gehört auf den Auslöser",
  "水印已盖好，今日辑录顺利": "Wasserzeichen gesetzt – viel Freude beim heutigen Sichten",
  "胶片会褪色，水印不会": "Film verblasst, Wasserzeichen nicht",
  "暗房灯已亮，慢慢冲": "Das Dunkelkammerlicht ist an – lassen Sie sich Zeit beim Entwickeln",
  "方寸虽小，皆有印记": "Klein im Format, dauerhaft geprägt",

  // UpdateDialog.vue
  "版本回退": "Versionsrückschritt",
  "软件更新": "Software-Update",
  "这是降级安装：旧版本会覆盖当前版本，且不会自动回滚。项目数据与设置可能已被新版本改写，旧版本未必能完整读取，可能出现不可逆的 bug——建议先备份工作目录。":
    "Dies ist eine Installation einer älteren Version: Sie überschreibt die aktuelle Version und wird nicht automatisch zurückgerollt. Projektdaten und Einstellungen wurden möglicherweise bereits von der neueren Version umgeschrieben; die ältere kann sie eventuell nicht vollständig lesen, irreversible Fehler sind möglich – sichern Sie zuerst den Arbeitsordner.",
  "安卓系统不允许覆盖安装更低版本，需先卸载当前应用，本地应用数据会一并清除。":
    "Android erlaubt keine Installation einer niedrigeren Version über die aktuelle. Deinstallieren Sie die App zuerst; die lokalen App-Daten werden dabei ebenfalls gelöscht.",
  "更新内容": "Neuerungen",
  "本次更新没有附更新说明。": "Für dieses Update gibt es keine Versionshinweise.",
  "立即重启安装": "Jetzt neu starten und installieren",
  "稍后": "Später",
  "暂停": "Pausieren",
  "取消": "Abbrechen",
  "继续下载": "Download fortsetzen",
  "下载并降级": "Herunterladen und zurückstufen",
  "立即更新": "Jetzt aktualisieren",
  "发布页": "Release-Seite",
  "打开发布页": "Release-Seite öffnen",
  "本平台暂无自动更新包，请前往发布页手动下载":
    "Für diese Plattform gibt es kein automatisches Update – bitte manuell von der Release-Seite laden",
  "尚未检查更新。": "Noch nicht nach Updates gesucht.",

  // VersionListDialog.vue
  "版本列表": "Versionsliste",
  "当前 v{0}": "Aktuell v{0}",
  "{0} 个已发布版本": "{0} veröffentlichte Versionen",
  "正在读取版本列表…": "Versionsliste wird geladen…",
  "版本列表读取失败，可能是网络或接口限流。":
    "Versionsliste konnte nicht geladen werden – möglicherweise Netzwerkproblem oder API-Limit.",
  "重试": "Erneut versuchen",
  "暂无已发布版本。": "Noch keine veröffentlichten Versionen.",
  "当前": "Aktuell",
  "预发布": "Vorabversion",
  "最新": "Neueste",
  "正在使用": "In Verwendung",
  "更新": "Aktualisieren",
  "降级": "Zurückstufen",
  "降级到 v{0}？": "Auf v{0} zurückstufen?",
  "降级会用旧版本覆盖当前安装，且不会自动回滚。项目数据与设置可能已被新版本改写，旧版本未必能完整读取，可能出现不可逆的 bug——请先备份工作目录。":
    "Ein Zurückstufen überschreibt die aktuelle Installation mit der älteren Version und wird nicht automatisch zurückgerollt. Projektdaten und Einstellungen wurden möglicherweise bereits von der neueren Version umgeschrieben; die ältere kann sie eventuell nicht vollständig lesen, irreversible Fehler sind möglich – sichern Sie zuerst den Arbeitsordner.",
  "安卓系统不允许覆盖安装更低版本：确认后需先卸载当前应用，本地应用数据会一并清除。":
    "Android erlaubt keine Installation einer niedrigeren Version über die aktuelle: Nach der Bestätigung deinstallieren Sie die App zuerst; die lokalen App-Daten werden dabei ebenfalls gelöscht.",
  "仍要降级": "Trotzdem zurückstufen",
  "该版本没有附更新说明。": "Für diese Version gibt es keine Versionshinweise.",

  // stores/updater.ts
  "无法获取该版本的安装包信息，请前往发布页手动下载":
    "Installationspaket für diese Version nicht abrufbar – bitte manuell von der Release-Seite laden",
  "更新失败：{0}": "Update fehlgeschlagen: {0}",
  "请稍后重试，或前往下载页手动获取":
    "Bitte später erneut versuchen oder manuell von der Release-Seite laden",
  "安装失败：{0}": "Installation fehlgeschlagen: {0}",
  "请重试，或前往下载页手动获取": "Bitte erneut versuchen oder manuell von der Release-Seite laden",
  "下载中…": "Wird heruntergeladen…",
  "下载 {0}% · {1}": "Download {0}% · {1}",
  "下载 {0}%": "Download {0}%",
  "下载已暂停": "Download pausiert",
  "已暂停 · 已下载 {0}%": "Pausiert · {0}% geladen",
  "{0} 秒后自动重启安装": "Neustart zur Installation in {0} s",

  // core/updater.ts
  "该版本暂无适配当前平台的安装包，请前往发布页手动下载":
    "Für diese Version gibt es kein Paket für Ihre Plattform – bitte manuell von der Release-Seite laden",
  "没有适配当前平台的更新包，请前往下载页手动获取":
    "Kein Update-Paket für Ihre Plattform – bitte manuell von der Release-Seite laden",
  "更新包解析失败，请重新下载或前往下载页手动获取":
    "Update-Paket konnte nicht gelesen werden – erneut herunterladen oder manuell von der Release-Seite laden",
  "更新包内容为空，请重新下载或前往下载页手动获取":
    "Das Update-Paket ist leer – erneut herunterladen oder manuell von der Release-Seite laden",
  "更新包格式无法识别，请前往下载页手动获取":
    "Unbekanntes Format des Update-Pakets – bitte manuell von der Release-Seite laden",
  "无法定位程序目录": "Programmordner nicht gefunden",
  "无法定位数据目录": "Datenordner nicht gefunden",
  "已交给系统安装，按提示完成更新":
    "An den Systeminstaller übergeben – folgen Sie den Hinweisen",
  "更新包已就绪": "Update-Paket bereit",
  "{0} 个版本": "{0} Versionen",
  "正式版": "Stable",
  "测试版": "Beta",
  "没有这一类型的版本。": "Keine Versionen dieses Typs.",
}

export default messages
