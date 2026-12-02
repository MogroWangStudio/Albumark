// es · core
const messages: Record<string, string> = {
  // 导出面板
  "导出": "Exportar",
  "导出范围": "Rango de exportación",
  "已选 {0} / {1} 张": "Seleccionadas {0} / {1}",
  "共 {0} 张": "{0} fotos en total",
  "全部照片": "Todas las fotos",
  "自选": "Selección",
  "全部选择": "Seleccionar todo",
  "取消全选": "Quitar selección",
  "多个框选…": "Selección con marco…",
  "尚未选择照片，点击上方缩略图勾选要导出的图片。":
    "Aún no hay fotos seleccionadas. Toca las miniaturas de arriba para elegir las imágenes que quieres exportar.",
  "图像格式": "Formato de imagen",
  "JPG（体积小）": "JPG (más ligero)",
  "PNG（无损）": "PNG (sin pérdida)",
  "图像质量": "Calidad de imagen",
  "保留 EXIF 元数据": "Conservar metadatos EXIF",
  "图像长边像素": "Lado mayor (píxeles)",
  "原图": "Original",
  "自定义": "Personalizado",
  "文件名模板": "Plantilla de nombre de archivo",
  // 文件名令牌
  "机型": "Modelo de cámara",
  "镜头": "Objetivo",
  "光圈": "Apertura",
  "快门": "Obturación",
  "感光度": "Sensibilidad ISO",
  "焦距": "Distancia focal",
  "等效焦距": "Distancia focal equivalente",
  "拍摄日期": "Fecha de captura",
  "作者": "Autor",
  "文件名": "Nombre de archivo",
  "导出方式": "Modo de exportación",
  "选择一个文件夹，照片逐张写入其中。":
    "Elige una carpeta; las fotos se guardan una a una en ella.",
  "照片逐张写入公共 Documents/Albumark/ 下的按时间命名的文件夹。":
    "Las fotos se guardan una a una en una carpeta con marca de fecha dentro de Documents/Albumark/ público.",
  "导出完成后打开系统分享面板，选择应用直接发送，不在公共目录留副本。":
    "Al terminar la exportación se abre el panel de compartir del sistema para enviarlas directamente; no queda copia en carpetas públicas.",
  "预计大小": "Tamaño estimado",
  "估算中…": "Calculando…",
  "约 {0}": "Aprox. {0}",
  "开始导出": "Iniciar exportación",
  "已导出 {0} 张照片。": "Se exportaron {0} fotos.",
  "已导出 {0} 张照片，{1} 张失败。": "Se exportaron {0} fotos; {1} fallaron.",
  "打开所在文件夹": "Mostrar en la carpeta",
  "完成": "Listo",
  "ZIP 压缩包": "Archivo ZIP",
  "文件夹（逐张写入）": "Carpeta (una a una)",
  "分享": "Compartir",

  // 框选弹窗
  "框选要导出的照片": "Seleccionar con marco las fotos a exportar",
  "拖框批量选择，或按住 Shift 点击首尾连续选段；单张点击切换勾选。":
    "Arrastra un marco para seleccionar varias, o pulsa Shift y haz clic en la primera y la última para elegir un tramo continuo; un clic en una foto alterna su selección.",
  "已选 {0} / {1}": "Seleccionadas {0} / {1}",
  "取消": "Cancelar",
  "确定": "Aceptar",

  // 工作项目 / 工作目录导出
  "导出工作目录": "Exportar carpeta de trabajo",
  "导出工作项目": "Exportar proyecto de trabajo",
  "「{0}」": "«{0}»",
  "个文件": "archivos",
  "正在统计文件…": "Contando archivos…",
  "导出格式": "Formato de exportación",
  "文件夹": "Carpeta",
  "确认后选择保存位置，打包为 ZIP 压缩包。":
    "Tras confirmar, elige dónde guardar; se empaqueta como archivo ZIP.",
  "确认后选择导出位置，文件夹原样复制。":
    "Tras confirmar, elige dónde exportar; la carpeta se copia tal cual.",
  "将写入公共 Documents/Albumark/ 下按名称与时间命名的位置。":
    "Se guardará en una ubicación dentro de Documents/Albumark/ público, con nombre y fecha.",
  "导出内容为原样备份，含项目清单，解压到工作目录即可重新识别打开。":
    "La exportación es una copia fiel, incluida la lista del proyecto; descomprímela en una carpeta de trabajo para volver a reconocerla y abrirla.",
  "导出失败：{0}": "Error de exportación: {0}",
  "正在导出「{0}」…": "Exportando «{0}»…",
  "{0} / {1} 个文件": "{0} / {1} archivos",
  "已导出「{0}」": "Se exportó «{0}»",
  "选择导出位置": "Elegir ubicación de exportación",
  "目标位置已有同名文件夹，换一个位置或重命名后再导出":
    "Ya existe una carpeta con el mismo nombre en el destino. Elige otra ubicación o cambia el nombre y vuelve a exportar.",

  // 导入照片预览
  "导入照片": "Importar fotos",
  "已选择 {0} 张照片": "{0} fotos seleccionadas",
  "照片入库方式": "Modo de importación",
  "复制原文件": "Copiar archivos originales",
  "链接源文件": "Vincular archivos originales",
  "导入": "Importar",

  // 工作项目导入
  "导入工作项目": "Importar proyecto de trabajo",
  "从导出的备份导入一个工作项目到当前工作目录——ZIP 压缩包或项目文件夹（含 albumark.json 清单）均可识别。":
    "Importa un proyecto de trabajo desde una copia exportada a la carpeta de trabajo actual: se reconocen tanto archivos ZIP como carpetas de proyecto (con la lista albumark.json).",
  "选择 ZIP 文件…": "Elegir archivo ZIP…",
  "选择项目文件夹…": "Elegir carpeta de proyecto…",
  "导入失败：{0}": "Error de importación: {0}",
  "关闭": "Cerrar",
  "正在导入…": "Importando…",
  "已导入 {0} 个文件": "Se importaron {0} archivos",
  "已导入 {0} 个工作项目": "Se importaron {0} proyectos de trabajo",
  "已导入「{0}」": "Se importó «{0}»",
  "{0} 张照片 · 已加入当前工作目录的项目列表":
    "{0} fotos · Añadidas a la lista de proyectos de la carpeta de trabajo actual",
  "复制文件夹…": "Copiando carpeta…",
  "选择工作项目文件夹": "Elegir carpeta de proyecto de trabajo",

  // 链接导入
  "从链接导入照片": "Importar fotos desde enlaces",
  "导入中…": "Importando…",
  "开始导入": "Iniciar importación",
  "已导入 {0} 张": "{0} importadas",

  // 空状态问候
  "夜深了": "Es muy tarde",
  "早上好": "Buenos días",
  "中午好": "Buenas tardes",
  "下午好": "Buenas tardes",
  "晚上好": "Buenas noches",
  "选择或拖入照片，开始今天的辑录。":
    "Elige o arrastra fotos para empezar la edición de hoy.",
  "选择照片": "Elegir fotos",
  "导入链接": "Importar enlaces",

  // 失联重定位
  "重新定位源文件": "Volver a vincular archivos originales",
  "按文件名在所选文件夹中匹配到 {0} / {1} 张失联照片，识别码一致的已默认勾选":
    "Se encontraron {0} / {1} fotos perdidas por nombre de archivo en la carpeta elegida; las que coinciden en identificador ya están marcadas.",
  "识别码一致": "Identificador coincide",
  "内容不符": "Contenido distinto",
  "文件夹里没有同名文件": "No hay ningún archivo con el mismo nombre en esta carpeta",
  "未找到": "No encontrado",
  "重新定位": "Volver a vincular",

  // 字体选择
  "选择字体": "Elegir fuente",
  "搜索字体": "Buscar fuentes",
  "搜索字体，回车应用输入的名称": "Busca fuentes; pulsa Intro para aplicar el nombre escrito",
  "按语言分类": "Agrupar por idioma",
  "全部": "Todas",
  "中文": "Chino",
  "西文": "Latino",
  "日文": "Japonés",
  "韩文": "Coreano",
  "等宽": "Monoespaciada",
  "其他": "Otras",
  "系统字体": "Fuentes del sistema",
  "正在读取系统字体…": "Cargando fuentes del sistema…",
  "没有匹配的字体，回车可应用输入的名称。":
    "No hay fuentes coincidentes; pulsa Intro para aplicar el nombre escrito.",
  "浏览器未授权读取系统字体，列表为常用字体清单；可直接键入字体名称后回车。":
    "El navegador no ha dado acceso a las fuentes del sistema, así que la lista muestra fuentes habituales; puedes escribir el nombre de una fuente y pulsar Intro.",
  "已使用字体「{0}」": "Fuente en uso: «{0}»",

  // stores: export / images
  "没有选择要导出的照片": "No hay fotos seleccionadas para exportar",
  "浏览器版本仅支持导出 ZIP，已自动切换":
    "La versión de navegador solo admite exportar en ZIP; se cambió automáticamente",
  "没有照片导出成功": "Ninguna foto se exportó correctamente",
  "已导出 {0} 张照片": "Se exportaron {0} fotos",
  "分享失败，请重试": "No se pudo compartir; inténtalo de nuevo",
  "{0}：{1}": "{0}: {1}",
  "这批照片都没有 EXIF 拍摄信息，相关令牌会留空":
    "Ninguna de estas fotos tiene información de captura EXIF; los tokens correspondientes quedan vacíos",
  "有 {0} 张照片缺少 EXIF 拍摄信息，相关令牌会留空":
    "{0} fotos no tienen información de captura EXIF; los tokens correspondientes quedan vacíos",
  "仅支持 JPG/PNG 图片链接": "Solo se admiten enlaces de imagen JPG/PNG",
}

export default messages
