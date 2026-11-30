// fr · app
const messages: Record<string, string> = {
  // App.vue
  "已跳过 {0} 个非 JPG/PNG 文件": "{0} fichiers non JPG/PNG ignorés",
  "选择照片": "Choisir des photos",
  "适应窗口": "Ajuster à la fenêtre",
  "实际大小 100%": "Taille réelle 100 %",
  "收起操作面板": "Masquer le panneau de réglages",
  "展开操作面板": "Afficher le panneau de réglages",
  "导入照片…": "Importer des photos…",
  "套用预设「{0}」": "Appliquer le préréglage « {0} »",
  "已将「{0}」套用到这张照片": "« {0} » appliqué à cette photo",
  "设为当前照片": "Définir comme photo actuelle",
  "重新定位源文件…": "Relocaliser le fichier source…",
  "从项目中移除": "Retirer du projet",
  "定位原文件": "Localiser le fichier d’origine",
  "再侧滑一次退出应用": "Balayez encore une fois pour quitter",
  "水印": "Filigrane",
  "调节": "Réglages",
  "裁剪": "Recadrage",
  "导出": "Exporter",
  "收起面板": "Masquer le panneau",
  "展开面板": "Afficher le panneau",

  // AppTitleBar.vue
  "水印工作室的草稿不进入撤销历史": "Les brouillons de l’atelier filigrane ne figurent pas dans l’historique d’annulation",
  "撤销{0}（{1}Z）": "Annuler {0} ({1}Z)",
  "没有可撤销的操作": "Rien à annuler",
  "重做{0}（{1}⇧Z）": "Rétablir {0} ({1}⇧Z)",
  "没有可重做的操作": "Rien à rétablir",
  "本次会话": "Cette session",
  "工作区": "Espace de travail",
  "撤销与重做": "Annuler et rétablir",
  "撤销": "Annuler",
  "重做": "Rétablir",
  "主工具": "Outils principaux",
  "导入图片": "Importer des images",
  "先进入工作区后才能导入": "Ouvrez un espace de travail avant d’importer",
  "水印工作室": "Atelier filigrane",
  "设置": "Paramètres",
  "第 5 张底片，往往是最好的一张": "La cinquième vue est souvent la meilleure",
  "连点五次的手速，适合去按快门": "Cette vitesse de cinq clics ferait un bon déclencheur",
  "水印已盖好，今日辑录顺利": "Filigrane apposé — bonne sélection aujourd’hui",
  "胶片会褪色，水印不会": "La pellicule se fane, pas le filigrane",
  "暗房灯已亮，慢慢冲": "La lampe du laboratoire est allumée — prenez votre temps",
  "方寸虽小，皆有印记": "Petit cadre, grande empreinte",

  // UpdateDialog.vue
  "版本回退": "Retour à une version antérieure",
  "软件更新": "Mise à jour",
  "这是降级安装：旧版本会覆盖当前版本，且不会自动回滚。项目数据与设置可能已被新版本改写，旧版本未必能完整读取，可能出现不可逆的 bug——建议先备份工作目录。":
    "Il s’agit d’une rétrogradation : l’ancienne version remplacera la version actuelle et aucun retour automatique n’est possible. Les données de projet et les réglages ont peut-être déjà été réécrits par la version récente, que l’ancienne ne saura pas forcément relire ; des bugs irréversibles sont possibles — sauvegardez d’abord votre dossier de travail.",
  "安卓系统不允许覆盖安装更低版本，需先卸载当前应用，本地应用数据会一并清除。":
    "Android n’autorise pas l’installation d’une version inférieure par-dessus l’actuelle. Désinstallez d’abord l’application : les données locales seront effacées.",
  "更新内容": "Nouveautés",
  "本次更新没有附更新说明。": "Aucune note de version pour cette mise à jour.",
  "立即重启安装": "Redémarrer et installer",
  "稍后": "Plus tard",
  "暂停": "Suspendre",
  "取消": "Annuler",
  "继续下载": "Reprendre le téléchargement",
  "下载并降级": "Télécharger et rétrograder",
  "立即更新": "Mettre à jour",
  "发布页": "Page de publication",
  "打开发布页": "Ouvrir la page de publication",
  "本平台暂无自动更新包，请前往发布页手动下载":
    "Aucun paquet de mise à jour automatique pour cette plateforme — téléchargez-le depuis la page de publication",
  "尚未检查更新。": "Aucune recherche de mise à jour effectuée.",

  // VersionListDialog.vue
  "版本列表": "Liste des versions",
  "当前 v{0}": "Actuelle : v{0}",
  "{0} 个已发布版本": "{0} versions publiées",
  "正在读取版本列表…": "Chargement des versions…",
  "版本列表读取失败，可能是网络或接口限流。":
    "Impossible de charger la liste des versions — le réseau ou la limite d’appels de l’API en est peut-être la cause.",
  "重试": "Réessayer",
  "暂无已发布版本。": "Aucune version publiée pour l’instant.",
  "当前": "Actuelle",
  "预发布": "Préversion",
  "最新": "Dernière",
  "正在使用": "Utilisée",
  "更新": "Mettre à jour",
  "降级": "Rétrograder",
  "降级到 v{0}？": "Rétrograder vers v{0} ?",
  "降级会用旧版本覆盖当前安装，且不会自动回滚。项目数据与设置可能已被新版本改写，旧版本未必能完整读取，可能出现不可逆的 bug——请先备份工作目录。":
    "Une rétrogradation remplace l’installation actuelle par l’ancienne version, sans retour automatique. Les données de projet et les réglages ont peut-être déjà été réécrits par la version récente, que l’ancienne ne saura pas forcément relire ; des bugs irréversibles sont possibles — sauvegardez d’abord votre dossier de travail.",
  "安卓系统不允许覆盖安装更低版本：确认后需先卸载当前应用，本地应用数据会一并清除。":
    "Android n’autorise pas l’installation d’une version inférieure par-dessus l’actuelle : après confirmation, désinstallez l’application ; les données locales seront effacées.",
  "仍要降级": "Rétrograder quand même",
  "该版本没有附更新说明。": "Aucune note de version pour cette version.",

  // stores/updater.ts
  "无法获取该版本的安装包信息，请前往发布页手动下载":
    "Impossible d’obtenir les informations d’installation de cette version — téléchargez-la depuis la page de publication",
  "更新失败：{0}": "Échec de la mise à jour : {0}",
  "请稍后重试，或前往下载页手动获取":
    "Réessayez plus tard ou téléchargez-la depuis la page de publication",
  "安装失败：{0}": "Échec de l’installation : {0}",
  "请重试，或前往下载页手动获取": "Réessayez ou téléchargez-la depuis la page de publication",
  "下载中…": "Téléchargement…",
  "下载 {0}% · {1}": "Téléchargement {0} % · {1}",
  "下载 {0}%": "Téléchargement {0} %",
  "下载已暂停": "Téléchargement suspendu",
  "已暂停 · 已下载 {0}%": "Suspendu · {0} % téléchargés",
  "{0} 秒后自动重启安装": "Redémarrage pour installer dans {0} s",

  // core/updater.ts
  "该版本暂无适配当前平台的安装包，请前往发布页手动下载":
    "Aucun paquet pour cette plateforme n’est disponible pour cette version — téléchargez-le depuis la page de publication",
  "没有适配当前平台的更新包，请前往下载页手动获取":
    "Aucun paquet de mise à jour ne correspond à cette plateforme — téléchargez-le depuis la page de publication",
  "更新包解析失败，请重新下载或前往下载页手动获取":
    "Impossible d’analyser le paquet de mise à jour — téléchargez-le à nouveau ou depuis la page de publication",
  "更新包内容为空，请重新下载或前往下载页手动获取":
    "Le paquet de mise à jour est vide — téléchargez-le à nouveau ou depuis la page de publication",
  "更新包格式无法识别，请前往下载页手动获取":
    "Format de paquet non reconnu — téléchargez-le depuis la page de publication",
  "无法定位程序目录": "Impossible de localiser le dossier du programme",
  "无法定位数据目录": "Impossible de localiser le dossier des données",
  "已交给系统安装，按提示完成更新":
    "Installation confiée au système — suivez les instructions pour terminer",
  "更新包已就绪": "Paquet de mise à jour prêt",
  "{0} 个版本": "{0} versions",
  "正式版": "Stable",
  "测试版": "Bêta",
  "没有这一类型的版本。": "Aucune version de ce type.",
}

export default messages
