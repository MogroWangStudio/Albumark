// fr · core
const messages: Record<string, string> = {
  // 导出面板
  "导出": "Exporter",
  "导出范围": "Plage d’exportation",
  "已选 {0} / {1} 张": "{0} / {1} sélectionnées",
  "共 {0} 张": "{0} photos au total",
  "全部照片": "Toutes les photos",
  "自选": "Sélection",
  "全部选择": "Tout sélectionner",
  "取消全选": "Tout désélectionner",
  "多个框选…": "Sélection par cadre…",
  "尚未选择照片，点击上方缩略图勾选要导出的图片。":
    "Aucune photo sélectionnée. Cliquez sur les vignettes ci-dessus pour choisir les images à exporter.",
  "图像格式": "Format d’image",
  "JPG（体积小）": "JPG (plus léger)",
  "PNG（无损）": "PNG (sans perte)",
  "图像质量": "Qualité d’image",
  "保留 EXIF 元数据": "Conserver les métadonnées EXIF",
  "图像长边像素": "Grand côté (pixels)",
  "原图": "Originale",
  "自定义": "Personnalisé",
  "文件名模板": "Modèle de nom de fichier",
  // 文件名令牌
  "机型": "Boîtier",
  "镜头": "Objectif",
  "光圈": "Ouverture",
  "快门": "Vitesse d’obturation",
  "感光度": "Sensibilité ISO",
  "焦距": "Focale",
  "等效焦距": "Focale équivalente",
  "拍摄日期": "Date de prise de vue",
  "作者": "Auteur",
  "文件名": "Nom de fichier",
  "导出方式": "Mode d’exportation",
  "选择一个文件夹，照片逐张写入其中。":
    "Choisissez un dossier ; les photos y sont écrites une par une.",
  "照片逐张写入公共 Documents/Albumark/ 下的按时间命名的文件夹。":
    "Les photos sont écrites une par une dans un dossier daté sous Documents/Albumark/ (dossier public).",
  "导出完成后打开系统分享面板，选择应用直接发送，不在公共目录留副本。":
    "À la fin de l’exportation, le panneau de partage du système s’ouvre pour un envoi direct ; aucune copie ne reste dans les dossiers publics.",
  "预计大小": "Taille estimée",
  "估算中…": "Estimation…",
  "约 {0}": "Environ {0}",
  "开始导出": "Lancer l’exportation",
  "已导出 {0} 张照片。": "{0} photos exportées.",
  "已导出 {0} 张照片，{1} 张失败。": "{0} photos exportées, {1} en échec.",
  "打开所在文件夹": "Afficher dans le dossier",
  "完成": "Terminé",
  "ZIP 压缩包": "Archive ZIP",
  "文件夹（逐张写入）": "Dossier (une par une)",
  "分享": "Partager",

  // 框选弹窗
  "框选要导出的照片": "Sélectionner les photos à exporter",
  "拖框批量选择，或按住 Shift 点击首尾连续选段；单张点击切换勾选。":
    "Tracez un cadre pour sélectionner plusieurs photos, ou Maj+clic sur la première et la dernière pour une plage continue ; un clic sur une photo bascule sa sélection.",
  "已选 {0} / {1}": "{0} / {1} sélectionnées",
  "取消": "Annuler",
  "确定": "OK",

  // 工作项目 / 工作目录导出
  "导出工作目录": "Exporter le dossier de travail",
  "导出工作项目": "Exporter le projet de travail",
  "「{0}」": "« {0} »",
  "个文件": "fichiers",
  "正在统计文件…": "Comptage des fichiers…",
  "导出格式": "Format d’exportation",
  "文件夹": "Dossier",
  "确认后选择保存位置，打包为 ZIP 压缩包。":
    "Après confirmation, choisissez l’emplacement ; le tout est compressé en archive ZIP.",
  "确认后选择导出位置，文件夹原样复制。":
    "Après confirmation, choisissez l’emplacement ; le dossier est copié tel quel.",
  "将写入公共 Documents/Albumark/ 下按名称与时间命名的位置。":
    "Sera écrit à un emplacement nommé d’après le nom et la date, sous Documents/Albumark/ (dossier public).",
  "导出内容为原样备份，含项目清单，解压到工作目录即可重新识别打开。":
    "L’export est une sauvegarde à l’identique, manifeste inclus ; décompressez-la dans un dossier de travail pour qu’elle soit reconnue et rouverte.",
  "导出失败：{0}": "Échec de l’exportation : {0}",
  "正在导出「{0}」…": "Exportation de « {0} »…",
  "{0} / {1} 个文件": "{0} / {1} fichiers",
  "已导出「{0}」": "« {0} » exporté",
  "选择导出位置": "Choisir l’emplacement d’exportation",
  "目标位置已有同名文件夹，换一个位置或重命名后再导出":
    "Un dossier du même nom existe déjà à destination. Choisissez un autre emplacement ou renommez, puis exportez à nouveau.",

  // 导入照片预览
  "导入照片": "Importer des photos",
  "已选择 {0} 张照片": "{0} photos sélectionnées",
  "照片入库方式": "Mode d’importation",
  "复制原文件": "Copier les fichiers d’origine",
  "链接源文件": "Lier les fichiers source",
  "导入": "Importer",

  // 工作项目导入
  "导入工作项目": "Importer un projet de travail",
  "从导出的备份导入一个工作项目到当前工作目录——ZIP 压缩包或项目文件夹（含 albumark.json 清单）均可识别。":
    "Importez un projet de travail depuis une sauvegarde exportée vers le dossier de travail actuel — les archives ZIP comme les dossiers de projet (avec un manifeste albumark.json) sont reconnus.",
  "选择 ZIP 文件…": "Choisir un fichier ZIP…",
  "选择项目文件夹…": "Choisir un dossier de projet…",
  "导入失败：{0}": "Échec de l’importation : {0}",
  "关闭": "Fermer",
  "正在导入…": "Importation…",
  "已导入 {0} 个文件": "{0} fichiers importés",
  "已导入 {0} 个工作项目": "{0} projets de travail importés",
  "已导入「{0}」": "« {0} » importé",
  "{0} 张照片 · 已加入当前工作目录的项目列表":
    "{0} photos · Ajoutées à la liste des projets du dossier de travail actuel",
  "复制文件夹…": "Copie du dossier…",
  "选择工作项目文件夹": "Choisir le dossier du projet de travail",

  // 链接导入
  "从链接导入照片": "Importer des photos depuis des liens",
  "导入中…": "Importation…",
  "开始导入": "Lancer l’importation",
  "已导入 {0} 张": "{0} photos importées",

  // 空状态问候
  "夜深了": "Il se fait tard",
  "早上好": "Bonjour",
  "中午好": "Bon après-midi",
  "下午好": "Bon après-midi",
  "晚上好": "Bonsoir",
  "选择或拖入照片，开始今天的辑录。":
    "Choisissez ou déposez des photos pour commencer la sélection du jour.",
  "选择照片": "Choisir des photos",
  "导入链接": "Importer des liens",

  // 失联重定位
  "重新定位源文件": "Relocaliser les fichiers source",
  "按文件名在所选文件夹中匹配到 {0} / {1} 张失联照片，识别码一致的已默认勾选":
    "{0} / {1} photos introuvables ont été appariées par nom de fichier dans le dossier choisi ; celles dont l’identifiant correspond sont cochées par défaut",
  "识别码一致": "Identifiant identique",
  "内容不符": "Contenu différent",
  "文件夹里没有同名文件": "Aucun fichier de même nom dans ce dossier",
  "未找到": "Introuvable",
  "重新定位": "Relocaliser",

  // 字体选择
  "选择字体": "Choisir une police",
  "搜索字体": "Rechercher une police",
  "搜索字体，回车应用输入的名称": "Recherchez une police ; Entrée applique le nom saisi",
  "按语言分类": "Grouper par langue",
  "全部": "Toutes",
  "中文": "Chinois",
  "西文": "Latin",
  "日文": "Japonais",
  "韩文": "Coréen",
  "等宽": "Chasse fixe",
  "其他": "Autres",
  "系统字体": "Polices système",
  "正在读取系统字体…": "Lecture des polices système…",
  "没有匹配的字体，回车可应用输入的名称。":
    "Aucune police correspondante ; appuyez sur Entrée pour appliquer le nom saisi.",
  "浏览器未授权读取系统字体，列表为常用字体清单；可直接键入字体名称后回车。":
    "Le navigateur n’a pas autorisé la lecture des polices système ; cette liste recense les polices courantes. Saisissez un nom de police puis validez par Entrée.",
  "已使用字体「{0}」": "Police « {0} » appliquée",

  // stores: export / images
  "没有选择要导出的照片": "Aucune photo sélectionnée pour l’exportation",
  "浏览器版本仅支持导出 ZIP，已自动切换":
    "La version navigateur ne prend en charge que l’export ZIP ; le mode a été changé automatiquement",
  "没有照片导出成功": "Aucune photo n’a pu être exportée",
  "已导出 {0} 张照片": "{0} photos exportées",
  "分享失败，请重试": "Échec du partage, veuillez réessayer",
  "{0}：{1}": "{0} : {1}",
  "这批照片都没有 EXIF 拍摄信息，相关令牌会留空":
    "Aucune de ces photos ne contient d’informations EXIF de prise de vue ; les jetons concernés resteront vides",
  "有 {0} 张照片缺少 EXIF 拍摄信息，相关令牌会留空":
    "{0} photos n’ont pas d’informations EXIF de prise de vue ; les jetons concernés resteront vides",
  "仅支持 JPG/PNG 图片链接": "Seuls les liens d’images JPG/PNG sont pris en charge",
}

export default messages
