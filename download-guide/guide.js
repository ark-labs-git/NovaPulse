/* ==========================================================================
   NOVAPULSE PC — DOWNLOAD GUIDE LANGUAGE LAYER
   Detects the browser language, lets the visitor switch, and remembers it.
   Fully standalone: no dependency on the app runtime.
   ========================================================================== */
(function () {
  "use strict";

  var STORAGE_KEY = "novapulse.guide.lang";

  // Where the built installer lives. Change this single line when the guide is
  // uploaded next to the executable on the download server (for example
  // "NovaPulse%20PC%20Setup%201.0.0.exe").
  var DOWNLOAD_URL = "https://github.com/ark-labs-git/NovaPulse/releases/latest/download/NovaPulse-Windows-Setup.exe";
  var DOWNLOAD_FILENAME = "NovaPulse-Windows-Setup.exe";
  var APP_VERSION = "1.0.2";

  var LANG_LIST = [
    { code: "en", native: "English" },
    { code: "fr", native: "Français" },
    { code: "de", native: "Deutsch" },
    { code: "es", native: "Español" },
    { code: "it", native: "Italiano" },
    { code: "pt", native: "Português" },
    { code: "nl", native: "Nederlands" },
    { code: "pl", native: "Polski" },
    { code: "tr", native: "Türkçe" },
    { code: "ru", native: "Русский" },
    { code: "uk", native: "Українська" },
    { code: "ar", native: "العربية" },
    { code: "ja", native: "日本語" },
    { code: "ko", native: "한국어" },
    { code: "zh", native: "中文" },
    { code: "sv", native: "Svenska" },
    { code: "hi", native: "हिन्दी" }
  ];

  var I18N = {
    en: {
      eyebrow: "FREE PC OPTIMIZER & BENCHMARK",
      tagline: "Make your PC feel new.",
      desc: "A free optimizer and benchmark for Windows. Clean the clutter, measure your hardware and get clear, actionable advice in one calm dashboard.",
      download: "Download for Windows",
      downloadNotice: "Your download should begin in a moment. When it finishes, open NovaPulse PC Setup from your browser's downloads to start installation.",
      meta: "Version 1.0.2 · Windows 10/11 · 64-bit",
      lang: "Display language",
      detect: "Detected from your browser:",
      req: "System requirements",
      reqOs: "Windows 10 or 11 (64-bit)",
      reqRam: "4 GB RAM minimum",
      reqDisk: "200 MB free disk space",
      reqAdmin: "Administrator rights recommended",
      steps: "Install in four steps",
      step1: "Download the installer",
      step2: "Choose your language",
      step3: "Run the setup",
      step4: "Launch NovaPulse",
      features: "Built for clarity",
      feat1: "One-click boost",
      feat2: "Hardware diagnostic",
      feat3: "Live benchmark",
      feat4: "Deep cleanup",
      faq: "Good to know",
      faqQ: "Is NovaPulse free?",
      faqA: "Yes. The optimizer and benchmark are free, with no account required.",
      shortcutQ: "Will setup create more than one desktop icon?",
      shortcutA: "It creates one NovaPulse PC shortcut on your desktop. A separate entry is also added to the Start menu.",
      footer: "NovaPulse PC — built for Windows. © 2026 NovaPulse."
    },
    fr: {
      eyebrow: "OPTIMISEUR & BENCHMARK PC GRATUIT",
      tagline: "Redonnez vie à votre PC.",
      desc: "Un optimiseur et un benchmark gratuits pour Windows. Nettoyez l'inutile, mesurez votre matériel et recevez des conseils clairs dans un tableau de bord apaisé.",
      download: "Télécharger pour Windows",
      downloadNotice: "Le téléchargement démarre dans un instant. Une fois terminé, ouvrez NovaPulse PC Setup depuis les téléchargements de votre navigateur pour lancer l'installation.",
      meta: "Version 1.0.2 · Windows 10/11 · 64 bits",
      lang: "Langue d'affichage",
      detect: "Détectée depuis votre navigateur :",
      req: "Configuration requise",
      reqOs: "Windows 10 ou 11 (64 bits)",
      reqRam: "4 Go de RAM minimum",
      reqDisk: "200 Mo d'espace disque libre",
      reqAdmin: "Droits administrateur recommandés",
      steps: "Installation en quatre étapes",
      step1: "Téléchargez l'installateur",
      step2: "Choisissez votre langue",
      step3: "Lancez l'installation",
      step4: "Ouvrez NovaPulse",
      features: "Pensé pour la clarté",
      feat1: "Boost en un clic",
      feat2: "Diagnostic matériel",
      feat3: "Benchmark en direct",
      feat4: "Nettoyage profond",
      faq: "Bon à savoir",
      faqQ: "NovaPulse est-il gratuit ?",
      faqA: "Oui. L'optimiseur et le benchmark sont gratuits, sans compte.",
      shortcutQ: "L'installation crée-t-elle plusieurs icônes sur le Bureau ?",
      shortcutA: "Elle crée un seul raccourci NovaPulse PC sur le Bureau. Une entrée distincte est aussi ajoutée au menu Démarrer.",
      footer: "NovaPulse PC — conçu pour Windows. © 2026 NovaPulse."
    },
    de: {
      eyebrow: "KOSTENLOSER PC-OPTIMIERER & BENCHMARK",
      tagline: "Mach deinen PC wieder wie neu.",
      desc: "Ein kostenloser Optimierer und Benchmark für Windows. Räume auf, miss deine Hardware und erhalte klare Empfehlungen in einem ruhigen Dashboard.",
      download: "Für Windows herunterladen",
      downloadNotice: "Der Download sollte gleich starten. Öffnen Sie nach Abschluss NovaPulse PC Setup in den Downloads Ihres Browsers, um die Installation zu starten.",
      meta: "Version 1.0.0 · Windows 10/11 · 64-Bit",
      lang: "Anzeigesprache",
      detect: "Aus deinem Browser erkannt:",
      req: "Systemanforderungen",
      reqOs: "Windows 10 oder 11 (64-Bit)",
      reqRam: "Mindestens 4 GB RAM",
      reqDisk: "200 MB freier Speicherplatz",
      reqAdmin: "Administratorrechte empfohlen",
      steps: "Installation in vier Schritten",
      step1: "Installer herunterladen",
      step2: "Sprache wählen",
      step3: "Setup starten",
      step4: "NovaPulse öffnen",
      features: "Für Klarheit gemacht",
      feat1: "Boost mit einem Klick",
      feat2: "Hardware-Diagnose",
      feat3: "Live-Benchmark",
      feat4: "Tiefenreinigung",
      faq: "Gut zu wissen",
      faqQ: "Ist NovaPulse kostenlos?",
      faqA: "Ja. Optimierer und Benchmark sind kostenlos, ohne Konto.",
      shortcutQ: "Erstellt die Installation mehrere Desktop-Symbole?",
      shortcutA: "Sie erstellt eine NovaPulse-PC-Verknüpfung auf dem Desktop. Ein separater Eintrag erscheint auch im Startmenü.",
      footer: "NovaPulse PC — für Windows gemacht. © 2026 NovaPulse."
    },
    es: {
      eyebrow: "OPTIMIZADOR Y BENCHMARK PC GRATIS",
      tagline: "Haz que tu PC se sienta como nuevo.",
      desc: "Un optimizador y benchmark gratuitos para Windows. Limpia, mide tu hardware y recibe consejos claros en un panel sereno.",
      download: "Descargar para Windows",
      downloadNotice: "La descarga debería comenzar en breve. Cuando termine, abre NovaPulse PC Setup desde las descargas del navegador para iniciar la instalación.",
      meta: "Versión 1.0.0 · Windows 10/11 · 64 bits",
      lang: "Idioma de la interfaz",
      detect: "Detectado desde tu navegador:",
      req: "Requisitos del sistema",
      reqOs: "Windows 10 u 11 (64 bits)",
      reqRam: "4 GB de RAM como mínimo",
      reqDisk: "200 MB de espacio libre",
      reqAdmin: "Se recomiendan permisos de administrador",
      steps: "Instala en cuatro pasos",
      step1: "Descarga el instalador",
      step2: "Elige tu idioma",
      step3: "Ejecuta la instalación",
      step4: "Abre NovaPulse",
      features: "Diseñado para la claridad",
      feat1: "Impulso en un clic",
      feat2: "Diagnóstico de hardware",
      feat3: "Benchmark en vivo",
      feat4: "Limpieza profunda",
      faq: "Bueno saberlo",
      faqQ: "¿NovaPulse es gratis?",
      faqA: "Sí. El optimizador y el benchmark son gratis, sin cuenta.",
      shortcutQ: "¿La instalación crea más de un icono en el escritorio?",
      shortcutA: "Crea un único acceso directo de NovaPulse PC en el escritorio. También añade una entrada al menú Inicio.",
      footer: "NovaPulse PC — hecho para Windows. © 2026 NovaPulse."
    },
    it: {
      eyebrow: "OTTIMIZZATORE E BENCHMARK PC GRATUITO",
      tagline: "Fai sembrare nuovo il tuo PC.",
      desc: "Un ottimizzatore e benchmark gratuito per Windows. Pulisci, misura l'hardware e ricevi consigli chiari in una dashboard essenziale.",
      download: "Scarica per Windows",
      downloadNotice: "Il download dovrebbe iniziare a breve. Al termine, apri NovaPulse PC Setup dai download del browser per avviare l'installazione.",
      meta: "Versione 1.0.0 · Windows 10/11 · 64 bit",
      lang: "Lingua dell'interfaccia",
      detect: "Rilevata dal browser:",
      req: "Requisiti di sistema",
      reqOs: "Windows 10 o 11 (64 bit)",
      reqRam: "Almeno 4 GB di RAM",
      reqDisk: "200 MB di spazio libero",
      reqAdmin: "Permessi di amministratore consigliati",
      steps: "Installa in quattro passaggi",
      step1: "Scarica il programma di installazione",
      step2: "Scegli la lingua",
      step3: "Avvia l'installazione",
      step4: "Apri NovaPulse",
      features: "Pensato per la chiarezza",
      feat1: "Boost con un clic",
      feat2: "Diagnostica hardware",
      feat3: "Benchmark in tempo reale",
      feat4: "Pulizia profonda",
      faq: "Buono a sapersi",
      faqQ: "NovaPulse è gratuito?",
      faqA: "Sì. Ottimizzatore e benchmark sono gratuiti, senza account.",
      shortcutQ: "L'installazione crea più di un'icona sul desktop?",
      shortcutA: "Crea un solo collegamento a NovaPulse PC sul desktop. Aggiunge anche una voce al menu Start.",
      footer: "NovaPulse PC — creato per Windows. © 2026 NovaPulse."
    },
    pt: {
      eyebrow: "OTIMIZADOR E BENCHMARK PC GRATUITO",
      tagline: "Faça o seu PC parecer novo.",
      desc: "Um otimizador e benchmark gratuito para Windows. Limpe, meça o seu hardware e receba conselhos claros num painel simples.",
      download: "Baixar para Windows",
      downloadNotice: "O download deve começar em instantes. Quando terminar, abra NovaPulse PC Setup nos downloads do navegador para iniciar a instalação.",
      meta: "Versão 1.0.0 · Windows 10/11 · 64 bits",
      lang: "Idioma da interface",
      detect: "Detetado no seu navegador:",
      req: "Requisitos do sistema",
      reqOs: "Windows 10 ou 11 (64 bits)",
      reqRam: "4 GB de RAM no mínimo",
      reqDisk: "200 MB de espaço livre",
      reqAdmin: "Permissões de administrador recomendadas",
      steps: "Instale em quatro passos",
      step1: "Baixe o instalador",
      step2: "Escolha o idioma",
      step3: "Execute a instalação",
      step4: "Abra o NovaPulse",
      features: "Feito para a clareza",
      feat1: "Impulso com um clique",
      feat2: "Diagnóstico de hardware",
      feat3: "Benchmark ao vivo",
      feat4: "Limpeza profunda",
      faq: "Bom saber",
      faqQ: "O NovaPulse é gratuito?",
      faqA: "Sim. O otimizador e o benchmark são gratuitos, sem conta.",
      shortcutQ: "A instalação cria mais de um ícone na área de trabalho?",
      shortcutA: "Ela cria um único atalho do NovaPulse PC na área de trabalho. Também adiciona uma entrada ao menu Iniciar.",
      footer: "NovaPulse PC — feito para Windows. © 2026 NovaPulse."
    },
    nl: {
      eyebrow: "GRATIS PC-OPTIMIZER & BENCHMARK",
      tagline: "Laat je pc weer als nieuw voelen.",
      desc: "Een gratis optimizer en benchmark voor Windows. Ruim op, meet je hardware en krijg helder advies in één rustig dashboard.",
      download: "Downloaden voor Windows",
      downloadNotice: "De download begint zo. Open na afloop NovaPulse PC Setup vanuit de downloads van je browser om de installatie te starten.",
      meta: "Versie 1.0.0 · Windows 10/11 · 64-bit",
      lang: "Weergavetaal",
      detect: "Gedetecteerd via je browser:",
      req: "Systeemvereisten",
      reqOs: "Windows 10 of 11 (64-bit)",
      reqRam: "Minimaal 4 GB RAM",
      reqDisk: "200 MB vrije schijfruimte",
      reqAdmin: "Beheerdersrechten aanbevolen",
      steps: "Installeren in vier stappen",
      step1: "Download de installer",
      step2: "Kies je taal",
      step3: "Start de installatie",
      step4: "Open NovaPulse",
      features: "Gemaakt voor helderheid",
      feat1: "Boost met één klik",
      feat2: "Hardwarediagnose",
      feat3: "Live benchmark",
      feat4: "Diepe opschoning",
      faq: "Goed om te weten",
      faqQ: "Is NovaPulse gratis?",
      faqA: "Ja. De optimizer en benchmark zijn gratis, zonder account.",
      shortcutQ: "Maakt de installatie meerdere pictogrammen op het bureaublad?",
      shortcutA: "Er wordt één NovaPulse PC-snelkoppeling op het bureaublad geplaatst. Er komt ook een aparte vermelding in het menu Start.",
      footer: "NovaPulse PC — gemaakt voor Windows. © 2026 NovaPulse."
    },
    pl: {
      eyebrow: "DARMOWY OPTYMALIZATOR I BENCHMARK PC",
      tagline: "Spraw, by Twój PC znów był jak nowy.",
      desc: "Darmowy optymalizator i benchmark dla Windows. Posprzątaj, zmierz sprzęt i otrzymaj jasne wskazówki w jednym spokojnym panelu.",
      download: "Pobierz dla Windows",
      downloadNotice: "Pobieranie powinno za chwilę się rozpocząć. Po jego zakończeniu otwórz NovaPulse PC Setup z listy pobranych plików przeglądarki.",
      meta: "Wersja 1.0.0 · Windows 10/11 · 64-bit",
      lang: "Język interfejsu",
      detect: "Wykryto w przeglądarce:",
      req: "Wymagania systemowe",
      reqOs: "Windows 10 lub 11 (64-bit)",
      reqRam: "Co najmniej 4 GB RAM",
      reqDisk: "200 MB wolnego miejsca",
      reqAdmin: "Zalecane uprawnienia administratora",
      steps: "Instalacja w czterech krokach",
      step1: "Pobierz instalator",
      step2: "Wybierz język",
      step3: "Uruchom instalację",
      step4: "Otwórz NovaPulse",
      features: "Stworzony dla przejrzystości",
      feat1: "Przyspieszenie jednym kliknięciem",
      feat2: "Diagnostyka sprzętu",
      feat3: "Benchmark na żywo",
      feat4: "Głębokie czyszczenie",
      faq: "Warto wiedzieć",
      faqQ: "Czy NovaPulse jest darmowy?",
      faqA: "Tak. Optymalizator i benchmark są darmowe, bez konta.",
      shortcutQ: "Czy instalacja utworzy więcej niż jedną ikonę na pulpicie?",
      shortcutA: "Utworzy jeden skrót NovaPulse PC na pulpicie. Osobny wpis pojawi się też w menu Start.",
      footer: "NovaPulse PC — stworzony dla Windows. © 2026 NovaPulse."
    },
    tr: {
      eyebrow: "ÜCRETSİZ PC OPTİMİZER VE BENCHMARK",
      tagline: "Bilgisayarınızı yeni gibi hissettirin.",
      desc: "Windows için ücretsiz bir optimize edici ve benchmark. Temizleyin, donanımınızı ölçün ve sade bir panelde net öneriler alın.",
      download: "Windows için indir",
      downloadNotice: "İndirme birazdan başlamalı. Tamamlandığında kurulumu başlatmak için tarayıcınızın indirmeler bölümünden NovaPulse PC Setup dosyasını açın.",
      meta: "Sürüm 1.0.0 · Windows 10/11 · 64-bit",
      lang: "Görüntüleme dili",
      detect: "Tarayıcınızdan algılandı:",
      req: "Sistem gereksinimleri",
      reqOs: "Windows 10 veya 11 (64-bit)",
      reqRam: "En az 4 GB RAM",
      reqDisk: "200 MB boş disk alanı",
      reqAdmin: "Yönetici izinleri önerilir",
      steps: "Dört adımda kurulum",
      step1: "Yükleyiciyi indirin",
      step2: "Dilinizi seçin",
      step3: "Kurulumu başlatın",
      step4: "NovaPulse'u açın",
      features: "Netlik için tasarlandı",
      feat1: "Tek tıkla hızlandırma",
      feat2: "Donanım teşhisi",
      feat3: "Canlı benchmark",
      feat4: "Derin temizlik",
      faq: "Bilmekte fayda var",
      faqQ: "NovaPulse ücretsiz mi?",
      faqA: "Evet. Optimize edici ve benchmark ücretsizdir, hesap gerekmez.",
      shortcutQ: "Kurulum masaüstünde birden fazla simge oluşturur mu?",
      shortcutA: "Masaüstüne tek bir NovaPulse PC kısayolu ekler. Başlat menüsüne de ayrı bir giriş eklenir.",
      footer: "NovaPulse PC — Windows için tasarlandı. © 2026 NovaPulse."
    },
    ru: {
      eyebrow: "БЕСПЛАТНЫЙ ОПТИМИЗАТОР И БЕНЧМАРК ПК",
      tagline: "Верните компьютеру ощущение новизны.",
      desc: "Бесплатный оптимизатор и бенчмарк для Windows. Уберите лишнее, измерьте железо и получите понятные советы в спокойной панели.",
      download: "Скачать для Windows",
      downloadNotice: "Загрузка скоро начнётся. После её завершения откройте NovaPulse PC Setup в списке загрузок браузера, чтобы начать установку.",
      meta: "Версия 1.0.0 · Windows 10/11 · 64 бит",
      lang: "Язык интерфейса",
      detect: "Определено в браузере:",
      req: "Системные требования",
      reqOs: "Windows 10 или 11 (64 бит)",
      reqRam: "Не менее 4 ГБ ОЗУ",
      reqDisk: "200 МБ свободного места",
      reqAdmin: "Рекомендуются права администратора",
      steps: "Установка за четыре шага",
      step1: "Скачайте установщик",
      step2: "Выберите язык",
      step3: "Запустите установку",
      step4: "Откройте NovaPulse",
      features: "Создан для ясности",
      feat1: "Ускорение в один клик",
      feat2: "Диагностика железа",
      feat3: "Живой бенчмарк",
      feat4: "Глубокая очистка",
      faq: "Полезно знать",
      faqQ: "NovaPulse бесплатен?",
      faqA: "Да. Оптимизатор и бенчмарк бесплатны, без аккаунта.",
      shortcutQ: "Установщик создаст несколько значков на рабочем столе?",
      shortcutA: "На рабочем столе появится один ярлык NovaPulse PC. Отдельная запись также будет добавлена в меню «Пуск».",
      footer: "NovaPulse PC — создан для Windows. © 2026 NovaPulse."
    },
    uk: {
      eyebrow: "БЕЗКОШТОВНИЙ ОПТИМІЗАТОР І БЕНЧМАРК ПК",
      tagline: "Поверніть комп'ютеру відчуття новизни.",
      desc: "Безкоштовний оптимізатор і бенчмарк для Windows. Приберіть зайве, виміряйте залізо й отримайте зрозумілі поради в спокійній панелі.",
      download: "Завантажити для Windows",
      downloadNotice: "Завантаження має незабаром початися. Коли воно завершиться, відкрийте NovaPulse PC Setup у списку завантажень браузера, щоб розпочати встановлення.",
      meta: "Версія 1.0.0 · Windows 10/11 · 64 біт",
      lang: "Мова інтерфейсу",
      detect: "Визначено у браузері:",
      req: "Системні вимоги",
      reqOs: "Windows 10 або 11 (64 біт)",
      reqRam: "Щонайменше 4 ГБ оперативної пам'яті",
      reqDisk: "200 МБ вільного місця",
      reqAdmin: "Рекомендуються права адміністратора",
      steps: "Встановлення за чотири кроки",
      step1: "Завантажте інсталятор",
      step2: "Оберіть мову",
      step3: "Запустіть встановлення",
      step4: "Відкрийте NovaPulse",
      features: "Створено для ясності",
      feat1: "Прискорення одним кліком",
      feat2: "Діагностика заліза",
      feat3: "Живий бенчмарк",
      feat4: "Глибоке очищення",
      faq: "Добре знати",
      faqQ: "NovaPulse безкоштовний?",
      faqA: "Так. Оптимізатор і бенчмарк безкоштовні, без акаунта.",
      shortcutQ: "Чи створить інсталятор кілька значків на робочому столі?",
      shortcutA: "На робочому столі з'явиться один ярлик NovaPulse PC. Окремий запис також буде в меню «Пуск».",
      footer: "NovaPulse PC — створено для Windows. © 2026 NovaPulse."
    },
    ar: {
      eyebrow: "محسّن واختبار أداء مجاني للحاسوب",
      tagline: "اجعل حاسوبك يبدو كالجديد.",
      desc: "محسّن واختبار أداء مجاني لنظام Windows. نظّف، وقِس عتادك، واحصل على نصائح واضحة في لوحة واحدة هادئة.",
      download: "تنزيل لنظام Windows",
      downloadNotice: "سيبدأ التنزيل بعد لحظات. بعد اكتماله، افتح NovaPulse PC Setup من قائمة التنزيلات في المتصفح لبدء التثبيت.",
      meta: "الإصدار 1.0.0 · Windows 10/11 · 64 بت",
      lang: "لغة العرض",
      detect: "تم اكتشافها من متصفحك:",
      req: "متطلبات النظام",
      reqOs: "Windows 10 أو 11 (64 بت)",
      reqRam: "ذاكرة وصول عشوائي 4 غيغابايت على الأقل",
      reqDisk: "200 ميغابايت مساحة حرة",
      reqAdmin: "يُنصح بصلاحيات المسؤول",
      steps: "التثبيت في أربع خطوات",
      step1: "نزّل برنامج التثبيت",
      step2: "اختر لغتك",
      step3: "شغّل التثبيت",
      step4: "افتح NovaPulse",
      features: "مصمم للوضوح",
      feat1: "تعزيز بنقرة واحدة",
      feat2: "تشخيص العتاد",
      feat3: "اختبار أداء مباشر",
      feat4: "تنظيف عميق",
      faq: "معلومة مفيدة",
      faqQ: "هل NovaPulse مجاني؟",
      faqA: "نعم. المحسّن واختبار الأداء مجانيان، دون حساب.",
      shortcutQ: "هل سينشئ التثبيت أكثر من أيقونة على سطح المكتب؟",
      shortcutA: "سيضيف اختصارًا واحدًا لـ NovaPulse PC إلى سطح المكتب، مع إدخال منفصل في قائمة ابدأ.",
      footer: "NovaPulse PC — مصمم لنظام Windows. © 2026 NovaPulse."
    },
    ja: {
      eyebrow: "無料PCオプティマイザー & ベンチマーク",
      tagline: "PCをもう一度新品のように。",
      desc: "Windows向けの無料オプティマイザーとベンチマーク。不要なファイルを整理し、ハードウェアを測定し、落ち着いたダッシュボードで明確な提案を受け取れます。",
      download: "Windows版をダウンロード",
      downloadNotice: "ダウンロードはまもなく始まります。完了したら、ブラウザーのダウンロード一覧からNovaPulse PC Setupを開いてインストールを開始してください。",
      meta: "バージョン 1.0.0 · Windows 10/11 · 64ビット",
      lang: "表示言語",
      detect: "ブラウザから検出:",
      req: "動作環境",
      reqOs: "Windows 10 または 11(64ビット)",
      reqRam: "RAM 4GB以上",
      reqDisk: "空きディスク容量 200MB",
      reqAdmin: "管理者権限を推奨",
      steps: "4ステップでインストール",
      step1: "インストーラーをダウンロード",
      step2: "言語を選択",
      step3: "セットアップを実行",
      step4: "NovaPulseを起動",
      features: "明快さのために",
      feat1: "ワンクリックブースト",
      feat2: "ハードウェア診断",
      feat3: "ライブベンチマーク",
      feat4: "深層クリーニング",
      faq: "知っておきたいこと",
      faqQ: "NovaPulseは無料ですか?",
      faqA: "はい。オプティマイザーとベンチマークはアカウント不要で無料です。",
      shortcutQ: "デスクトップにアイコンが複数作成されますか？",
      shortcutA: "デスクトップにはNovaPulse PCのショートカットが1つ作成されます。スタートメニューにも別の項目が追加されます。",
      footer: "NovaPulse PC — Windowsのために。© 2026 NovaPulse."
    },
    ko: {
      eyebrow: "무료 PC 최적화 및 벤치마크",
      tagline: "PC를 새것처럼 느끼게 하세요.",
      desc: "Windows용 무료 최적화 도구이자 벤치마크입니다. 불필요한 파일을 정리하고 하드웨어를 측정하며, 차분한 대시보드에서 명확한 조언을 받으세요.",
      download: "Windows용 다운로드",
      downloadNotice: "곧 다운로드가 시작됩니다. 완료되면 브라우저 다운로드 목록에서 NovaPulse PC Setup을 열어 설치를 시작하세요.",
      meta: "버전 1.0.0 · Windows 10/11 · 64비트",
      lang: "표시 언어",
      detect: "브라우저에서 감지됨:",
      req: "시스템 요구 사항",
      reqOs: "Windows 10 또는 11(64비트)",
      reqRam: "최소 4GB RAM",
      reqDisk: "200MB 여유 디스크 공간",
      reqAdmin: "관리자 권한 권장",
      steps: "4단계로 설치",
      step1: "설치 프로그램 다운로드",
      step2: "언어 선택",
      step3: "설치 실행",
      step4: "NovaPulse 열기",
      features: "명확함을 위해",
      feat1: "원클릭 부스트",
      feat2: "하드웨어 진단",
      feat3: "실시간 벤치마크",
      feat4: "심층 정리",
      faq: "알아두면 좋아요",
      faqQ: "NovaPulse는 무료인가요?",
      faqA: "예. 최적화 도구와 벤치마크는 계정 없이 무료입니다.",
      shortcutQ: "바탕 화면에 아이콘이 두 개 이상 생기나요?",
      shortcutA: "바탕 화면에는 NovaPulse PC 바로 가기 하나가 생깁니다. 시작 메뉴에도 별도 항목이 추가됩니다.",
      footer: "NovaPulse PC — Windows를 위해. © 2026 NovaPulse."
    },
    zh: {
      eyebrow: "免费电脑优化与基准测试",
      tagline: "让你的电脑焕然一新。",
      desc: "面向 Windows 的免费优化与基准测试工具。清理冗杂、检测硬件，并在从容的仪表盘中获得清晰的建议。",
      download: "下载 Windows 版",
      downloadNotice: "下载即将开始。完成后，请从浏览器的下载列表中打开 NovaPulse PC Setup 以开始安装。",
      meta: "版本 1.0.0 · Windows 10/11 · 64 位",
      lang: "显示语言",
      detect: "已从浏览器检测:",
      req: "系统要求",
      reqOs: "Windows 10 或 11(64 位)",
      reqRam: "至少 4 GB 内存",
      reqDisk: "200 MB 可用磁盘空间",
      reqAdmin: "建议以管理员身份运行",
      steps: "四步完成安装",
      step1: "下载安装程序",
      step2: "选择语言",
      step3: "运行安装",
      step4: "打开 NovaPulse",
      features: "为清晰而生",
      feat1: "一键加速",
      feat2: "硬件诊断",
      feat3: "实时基准测试",
      feat4: "深度清理",
      faq: "值得了解",
      faqQ: "NovaPulse 免费吗?",
      faqA: "是的。优化与基准测试均免费，无需账户。",
      shortcutQ: "安装程序会在桌面创建多个图标吗？",
      shortcutA: "桌面上会创建一个 NovaPulse PC 快捷方式。开始菜单中也会添加一个独立条目。",
      footer: "NovaPulse PC — 为 Windows 打造。© 2026 NovaPulse."
    },
    sv: {
      eyebrow: "GRATIS PC-OPTIMERARE & BENCHMARK",
      tagline: "Få din dator att kännas som ny.",
      desc: "En gratis optimerare och benchmark för Windows. Rensa, mät din hårdvara och få tydliga råd i en lugn översikt.",
      download: "Ladda ner för Windows",
      downloadNotice: "Nedladdningen bör starta strax. När den är klar öppnar du NovaPulse PC Setup från webbläsarens nedladdningar för att starta installationen.",
      meta: "Version 1.0.0 · Windows 10/11 · 64-bit",
      lang: "Visningsspråk",
      detect: "Identifierat från din webbläsare:",
      req: "Systemkrav",
      reqOs: "Windows 10 eller 11 (64-bit)",
      reqRam: "Minst 4 GB RAM",
      reqDisk: "200 MB ledigt diskutrymme",
      reqAdmin: "Administratörsrättigheter rekommenderas",
      steps: "Installera i fyra steg",
      step1: "Ladda ner installationsprogrammet",
      step2: "Välj ditt språk",
      step3: "Kör installationen",
      step4: "Öppna NovaPulse",
      features: "Byggd för tydlighet",
      feat1: "Boost med ett klick",
      feat2: "Hårdvarudiagnos",
      feat3: "Live-benchmark",
      feat4: "Djuprengöring",
      faq: "Bra att veta",
      faqQ: "Är NovaPulse gratis?",
      faqA: "Ja. Optimeraren och benchmarken är gratis, utan konto.",
      shortcutQ: "Skapar installationen fler än en ikon på skrivbordet?",
      shortcutA: "Den skapar en NovaPulse PC-genväg på skrivbordet. En separat post läggs också till på Start-menyn.",
      footer: "NovaPulse PC — byggd för Windows. © 2026 NovaPulse."
    },
    hi: {
      eyebrow: "मुफ़्त पीसी ऑप्टिमाइज़र और बेंचमार्क",
      tagline: "अपने पीसी को नया जैसा महसूस कराएं।",
      desc: "Windows के लिए मुफ़्त ऑप्टिमाइज़र और बेंचमार्क। सफ़ाई करें, अपने हार्डवेयर को मापें और एक शांत डैशबोर्ड में स्पष्ट सुझाव पाएं।",
      download: "Windows के लिए डाउनलोड करें",
      downloadNotice: "डाउनलोड कुछ ही देर में शुरू होना चाहिए। पूरा होने पर इंस्टॉलेशन शुरू करने के लिए अपने ब्राउज़र की डाउनलोड सूची से NovaPulse PC Setup खोलें।",
      meta: "संस्करण 1.0.0 · Windows 10/11 · 64-बिट",
      lang: "प्रदर्शन भाषा",
      detect: "आपके ब्राउज़र से पहचानी गई:",
      req: "सिस्टम आवश्यकताएं",
      reqOs: "Windows 10 या 11 (64-बिट)",
      reqRam: "कम से कम 4 GB RAM",
      reqDisk: "200 MB खाली डिस्क स्थान",
      reqAdmin: "व्यवस्थापक अधिकार अनुशंसित",
      steps: "चार चरणों में इंस्टॉल करें",
      step1: "इंस्टॉलर डाउनलोड करें",
      step2: "अपनी भाषा चुनें",
      step3: "सेटअप चलाएं",
      step4: "NovaPulse खोलें",
      features: "स्पष्टता के लिए बनाया गया",
      feat1: "एक क्लिक में बूस्ट",
      feat2: "हार्डवेयर निदान",
      feat3: "लाइव बेंचमार्क",
      feat4: "गहरी सफ़ाई",
      faq: "जानना अच्छा है",
      faqQ: "क्या NovaPulse मुफ़्त है?",
      faqA: "हाँ। ऑप्टिमाइज़र और बेंचमार्क मुफ़्त हैं, किसी खाते की ज़रूरत नहीं।",
      shortcutQ: "क्या सेटअप डेस्कटॉप पर एक से ज़्यादा आइकन बनाएगा?",
      shortcutA: "डेस्कटॉप पर NovaPulse PC का एक शॉर्टकट बनेगा। Start मेनू में भी अलग प्रविष्टि जोड़ी जाएगी।",
      footer: "NovaPulse PC — Windows के लिए बनाया गया। © 2026 NovaPulse."
    }
  };

  var SUPPORTED = LANG_LIST.map(function (l) { return l.code; });

  function baseCode(tag) {
    return String(tag || "").toLowerCase().replace(/_/g, "-").split("-")[0];
  }

  function normalize(tag) {
    var code = baseCode(tag);
    return SUPPORTED.indexOf(code) !== -1 ? code : null;
  }

  function detectLanguage() {
    var candidates = (navigator.languages && navigator.languages.slice()) || [];
    candidates.push(navigator.language || navigator.userLanguage || "");
    for (var i = 0; i < candidates.length; i++) {
      var code = normalize(candidates[i]);
      if (code) return code;
    }
    return "en";
  }

  function nativeName(code) {
    for (var i = 0; i < LANG_LIST.length; i++) {
      if (LANG_LIST[i].code === code) return LANG_LIST[i].native;
    }
    return "English";
  }

  var detected = detectLanguage();
  var stored = null;
  try {
    stored = window.localStorage.getItem(STORAGE_KEY);
  } catch (e) {
    stored = null;
  }
  var current = normalize(stored) || detected;

  var select = document.getElementById("lang-select");
  var detectedLabel = document.getElementById("detected-lang");
  var downloadBtn = document.getElementById("download-btn");

  // Build the language selector once.
  LANG_LIST.forEach(function (lang) {
    var option = document.createElement("option");
    option.value = lang.code;
    option.textContent = lang.native;
    select.appendChild(option);
  });

  if (downloadBtn) {
    downloadBtn.setAttribute("href", DOWNLOAD_URL);
    downloadBtn.setAttribute("download", DOWNLOAD_FILENAME);
  }
  var downloadStatus = document.getElementById("download-status");
  if (downloadBtn && downloadStatus) {
    downloadBtn.addEventListener("click", function () {
      downloadStatus.textContent = (I18N[current] || I18N.en).downloadNotice;
      downloadStatus.hidden = false;
    });
  }

  function applyLanguage(code) {
    var dict = I18N[code] || I18N.en;
    var isRtl = code === "ar";

    document.documentElement.lang = code;
    document.documentElement.dir = isRtl ? "rtl" : "ltr";

    var nodes = document.querySelectorAll("[data-i18n]");
    for (var i = 0; i < nodes.length; i++) {
      var key = nodes[i].getAttribute("data-i18n");
      if (dict[key]) nodes[i].textContent = dict[key];
    }

    var metaNode = document.getElementById("download-meta");
    if (metaNode) {
      metaNode.textContent = code === "fr"
        ? "Version " + APP_VERSION + " · Windows 10/11 · 64 bits"
        : "Version " + APP_VERSION + " · Windows 10/11 · 64-bit";
    }

    if (downloadStatus && !downloadStatus.hidden) {
      downloadStatus.textContent = dict.downloadNotice || I18N.en.downloadNotice;
    }

    if (select) select.value = code;
    if (detectedLabel) detectedLabel.textContent = nativeName(detected);

    document.title = "NovaPulse PC — " + (dict.tagline || "Download & Install");
  }

  if (select) {
    select.addEventListener("change", function () {
      var chosen = normalize(select.value) || "en";
      current = chosen;
      try {
        window.localStorage.setItem(STORAGE_KEY, chosen);
      } catch (e) {
        /* storage disabled: the choice still applies for this visit */
      }
      applyLanguage(chosen);
    });
  }

  applyLanguage(current);

  // Exposed for the build-time consistency check (tools/check-guide.js).
  if (typeof window !== "undefined") {
    window.NovaGuide = {
      I18N: I18N,
      LANG_LIST: LANG_LIST,
      detectLanguage: detectLanguage,
      applyLanguage: applyLanguage
    };
  }
})();
