// es · app
const messages: Record<string, string> = {
  // App.vue
  "已跳过 {0} 个非 JPG/PNG 文件": "Se omitieron {0} archivos que no son JPG/PNG",
  "选择照片": "Elegir fotos",
  "适应窗口": "Ajustar a la ventana",
  "实际大小 100%": "Tamaño real 100%",
  "收起操作面板": "Ocultar panel de controles",
  "展开操作面板": "Mostrar panel de controles",
  "导入照片…": "Importar fotos…",
  "套用预设「{0}」": "Aplicar el ajuste «{0}»",
  "已将「{0}」套用到这张照片": "Se aplicó «{0}» a esta foto",
  "设为当前照片": "Usar como foto actual",
  "重新定位源文件…": "Volver a vincular el archivo original…",
  "从项目中移除": "Quitar del proyecto",
  "定位原文件": "Localizar el archivo original",
  "再侧滑一次退出应用": "Desliza de nuevo para salir",
  "水印": "Marca de agua",
  "调节": "Ajustar",
  "裁剪": "Recortar",
  "导出": "Exportar",
  "收起面板": "Ocultar panel",
  "展开面板": "Mostrar panel",

  // AppTitleBar.vue
  "水印工作室的草稿不进入撤销历史":
    "Los borradores del Estudio de marca de agua no entran en el historial de deshacer",
  "撤销{0}（{1}Z）": "Deshacer {0} ({1}Z)",
  "没有可撤销的操作": "No hay nada que deshacer",
  "重做{0}（{1}⇧Z）": "Rehacer {0} ({1}⇧Z)",
  "没有可重做的操作": "No hay nada que rehacer",
  "本次会话": "Esta sesión",
  "工作区": "Espacio de trabajo",
  "撤销与重做": "Deshacer y rehacer",
  "撤销": "Deshacer",
  "重做": "Rehacer",
  "主工具": "Herramientas principales",
  "导入图片": "Importar imágenes",
  "先进入工作区后才能导入": "Abre un espacio de trabajo antes de importar",
  "水印工作室": "Estudio de marca de agua",
  "设置": "Ajustes",
  "第 5 张底片，往往是最好的一张": "La quinta toma suele ser la mejor",
  "连点五次的手速，适合去按快门": "Esa rapidez de cinco clics pide un disparador",
  "水印已盖好，今日辑录顺利": "Marca de agua lista; que la edición de hoy fluya",
  "胶片会褪色，水印不会": "El negativo se desvanece; la marca de agua no",
  "暗房灯已亮，慢慢冲": "La luz del cuarto oscuro está encendida, tómate tu tiempo",
  "方寸虽小，皆有印记": "Pequeño formato, huella duradera",

  // UpdateDialog.vue
  "版本回退": "Revertir versión",
  "软件更新": "Actualización de la aplicación",
  "这是降级安装：旧版本会覆盖当前版本，且不会自动回滚。项目数据与设置可能已被新版本改写，旧版本未必能完整读取，可能出现不可逆的 bug——建议先备份工作目录。":
    "Es una instalación de versión anterior: la versión antigua sobrescribirá la actual y no se revertirá automáticamente. Puede que la versión nueva ya haya reescrito los datos del proyecto y los ajustes, así que la antigua quizá no los lea del todo bien y aparezcan fallos irreversibles: haz antes una copia de seguridad de la carpeta de trabajo.",
  "安卓系统不允许覆盖安装更低版本，需先卸载当前应用，本地应用数据会一并清除。":
    "Android no permite instalar una versión anterior sobre la actual. Desinstala primero la aplicación; los datos locales también se borrarán.",
  "更新内容": "Novedades",
  "本次更新没有附更新说明。": "Esta actualización no incluye notas de la versión.",
  "立即重启安装": "Reiniciar e instalar ahora",
  "稍后": "Más tarde",
  "暂停": "Pausar",
  "取消": "Cancelar",
  "继续下载": "Reanudar descarga",
  "下载并降级": "Descargar y revertir",
  "立即更新": "Actualizar ahora",
  "发布页": "Página de versiones",
  "打开发布页": "Abrir la página de versiones",
  "本平台暂无自动更新包，请前往发布页手动下载":
    "Esta plataforma aún no tiene paquete de actualización automática; descárgalo manualmente desde la página de versiones",
  "尚未检查更新。": "Aún no se han buscado actualizaciones.",

  // VersionListDialog.vue
  "版本列表": "Lista de versiones",
  "当前 v{0}": "Actual v{0}",
  "{0} 个已发布版本": "Versiones publicadas: {0}",
  "正在读取版本列表…": "Cargando versiones…",
  "版本列表读取失败，可能是网络或接口限流。":
    "No se pudo cargar la lista de versiones; puede deberse a la red o al límite de peticiones.",
  "重试": "Reintentar",
  "暂无已发布版本。": "Aún no hay versiones publicadas.",
  "当前": "Actual",
  "预发布": "Preliminar",
  "最新": "La más reciente",
  "正在使用": "En uso",
  "更新": "Actualizar",
  "降级": "Revertir",
  "降级到 v{0}？": "¿Revertir a v{0}?",
  "降级会用旧版本覆盖当前安装，且不会自动回滚。项目数据与设置可能已被新版本改写，旧版本未必能完整读取，可能出现不可逆的 bug——请先备份工作目录。":
    "La reversión sobrescribirá la instalación actual con la versión antigua y no se deshará automáticamente. Puede que la versión nueva ya haya reescrito los datos del proyecto y los ajustes, así que la antigua quizá no los lea del todo bien y aparezcan fallos irreversibles: haz antes una copia de seguridad de la carpeta de trabajo.",
  "安卓系统不允许覆盖安装更低版本：确认后需先卸载当前应用，本地应用数据会一并清除。":
    "Android no permite instalar una versión anterior sobre la actual: tras confirmar, desinstala primero la aplicación; los datos locales también se borrarán.",
  "仍要降级": "Revertir de todos modos",
  "该版本没有附更新说明。": "Esta versión no incluye notas de la versión.",

  // stores/updater.ts
  "无法获取该版本的安装包信息，请前往发布页手动下载":
    "No se pudo obtener la información del instalador de esta versión; descárgalo manualmente desde la página de versiones",
  "更新失败：{0}": "Error de actualización: {0}",
  "请稍后重试，或前往下载页手动获取":
    "Inténtalo de nuevo más tarde o descárgalo manualmente desde la página de descargas",
  "安装失败：{0}": "Error de instalación: {0}",
  "请重试，或前往下载页手动获取": "Inténtalo de nuevo o descárgalo manualmente desde la página de descargas",
  "下载中…": "Descargando…",
  "下载 {0}% · {1}": "Descargando {0}% · {1}",
  "下载 {0}%": "Descargando {0}%",
  "下载已暂停": "Descarga en pausa",
  "已暂停 · 已下载 {0}%": "En pausa · {0}% descargado",
  "{0} 秒后自动重启安装": "Reinicio para instalar en {0} s",

  // core/updater.ts
  "该版本暂无适配当前平台的安装包，请前往发布页手动下载":
    "Esta versión no tiene paquete para esta plataforma; descárgalo manualmente desde la página de versiones",
  "没有适配当前平台的更新包，请前往下载页手动获取":
    "No hay paquete de actualización para esta plataforma; descárgalo manualmente desde la página de descargas",
  "更新包解析失败，请重新下载或前往下载页手动获取":
    "No se pudo leer el paquete de actualización; descárgalo de nuevo o hazlo manualmente desde la página de descargas",
  "更新包内容为空，请重新下载或前往下载页手动获取":
    "El paquete de actualización está vacío; descárgalo de nuevo o hazlo manualmente desde la página de descargas",
  "更新包格式无法识别，请前往下载页手动获取":
    "Formato de paquete de actualización no reconocido; descárgalo manualmente desde la página de descargas",
  "无法定位程序目录": "No se pudo localizar la carpeta del programa",
  "无法定位数据目录": "No se pudo localizar la carpeta de datos",
  "已交给系统安装，按提示完成更新":
    "Se pasó al instalador del sistema; sigue las indicaciones para terminar",
  "更新包已就绪": "Paquete de actualización listo",
  "{0} 个版本": "{0} versiones",
  "正式版": "Estable",
  "测试版": "Beta",
  "没有这一类型的版本。": "No hay versiones de este tipo.",
}

export default messages
