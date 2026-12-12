// بيانات ثابتة: المسارات، المواسم، الثيمات، الطاقم الافتراضي.
// لتغيير جو العالم: زيد ثيم جديد بـ THEMES (ألوان + كلمات)، وبيطلع لحاله بالإعدادات.

window.TRACKS = [
  { id: 'sweets', name: 'ركن الحلويات', color: '#FF7AAE', region: 'السعودية · إشراف تسويق',
    sections: ['الحملات والعروض', 'التقارير والأرقام', 'متابعة الفريق', 'المحتوى والخطة'], agent: 'rokn-analyst' },
  { id: 'shai', name: 'شاي مرعي', color: '#8FD694', region: 'السعودية · تصاميم وإنستغرام',
    sections: ['بوستات الشهر', 'أفكار وتطوير', 'تسويق', 'تصاميم أخرى', 'الهوية والملاحظات'], agent: 'shai-studio' },
  { id: 'rawi', name: 'راوي الوثائقي', color: '#FF5360', region: 'الأردن · يوتيوب',
    sections: ['الحلقات', 'الريلز والشورتات', 'الثمبنيل', 'القناة'], agent: 'rawi-producer' },
  { id: 'ideas', name: 'أفكار المحتوى', color: '#B69CFF', region: 'تيك توك · إنستغرام · سلاسل',
    sections: ['تيك توك', 'إنستغرام', 'سلاسل'], agent: 'creative' },
  { id: 'general', name: 'مسار عام', color: '#7FD1E8', region: 'إنت وحياتك',
    sections: ['الدراسة', 'تطوير بالتسويق', 'مشاريع جانبية', 'إداريات', 'صحة وراحة'], agent: 'general' },
  { id: 'personal', name: 'شخصي', color: '#F59E7A', region: 'قوائم مؤقتة بموعد: سفر، مناسبات…',
    sections: [], agent: 'general' }
];

window.STAGES = ['فكرة', 'جاهز', 'شغّال', 'مراجعة', 'موافقة', 'تسليم'];
window.DIFF = [{ v: 1, n: 'خفيفة', xp: 10 }, { v: 2, n: 'متوسطة', xp: 20 }, { v: 3, n: 'ثقيلة', xp: 35 }];
window.LEVELS = ['مبتدئ', 'متدرّب', 'متمكّن', 'متمرّس', 'محترف', 'خبير', 'أستاذ', 'أسطورة'];

// الطاقم الافتراضي (الـ worker بيبعت القائمة الحقيقية من agents.json)
window.DEFAULT_CREW = [
  { id: 'rawi-producer', name: 'منتج راوي', icon: '🎬', track: 'rawi', role: 'حلقات، ريلز، ثمبنيل',
    hints: ['وين وصلت الحلقات؟ لخّص العوالق بـ 5 أسطر', 'اقترح 3 عناوين ثمبنيل للحلقة الجاية', 'راجع بيانات الرفع للحلقة 03'] },
  { id: 'shai-studio', name: 'استوديو شاي مرعي', icon: '🍵', track: 'shai', role: 'بوستات وتصاميم',
    hints: ['شو وضع بوستات هالشهر؟', 'جهّز 5 أفكار وتطوير للشهر الجاي'] },
  { id: 'rokn-analyst', name: 'محلّل ركن الحلويات', icon: '📊', track: 'sweets', role: 'حملات، أرقام، فريق',
    hints: ['جهّز فكرة عرض لرواتب هالشهر', 'اكتب ملخص أسبوعي من آخر أرقام'] },
  { id: 'creative', name: 'المبدع', icon: '✨', track: 'ideas', role: 'أفكار محتوى بالـ AI',
    hints: ['ولّد 6 أفكار ريلز لتيك توك عن الشتاء'] },
  { id: 'general', name: 'المساعد العام', icon: '🧭', track: 'general', role: 'دراسة وإداريات',
    hints: ['رتّب لي مهام الدبلوم هالأسبوع'] }
];

// مواسم ومناسبات (السعودية والأردن). الهجري تقديري وبيتأكد برؤية الهلال.
// size: L كبير، M متوسط، S صغير
window.SEASONS = [
  { d: '2026-12-15', n: 'موسم البرد: مشروبات وحلويات ساخنة', s: 'S', t: ['shai', 'sweets'] },
  { d: '2027-01-01', n: 'رأس السنة', s: 'S', t: ['sweets', 'shai', 'ideas'] },
  { d: '2027-01-30', n: 'عيد ميلاد الملك (الأردن)', s: 'S', t: ['rawi', 'general'] },
  { d: '2027-02-08', n: 'بداية رمضان', s: 'L', t: ['sweets', 'shai', 'rawi', 'ideas'], approx: true },
  { d: '2027-02-22', n: 'يوم التأسيس (السعودية)', s: 'M', t: ['sweets', 'shai'] },
  { d: '2027-03-09', n: 'عيد الفطر', s: 'L', t: ['sweets', 'shai', 'ideas'], approx: true },
  { d: '2027-03-11', n: 'يوم العلم (السعودية)', s: 'S', t: ['sweets', 'shai'] },
  { d: '2027-03-21', n: 'عيد الأم', s: 'M', t: ['sweets', 'shai', 'ideas'] },
  { d: '2027-05-15', n: 'عرفة وعيد الأضحى', s: 'L', t: ['sweets', 'shai', 'ideas'], approx: true },
  { d: '2027-05-21', n: 'اليوم العالمي للشاي', s: 'S', t: ['shai'] },
  { d: '2027-05-25', n: 'عيد الاستقلال (الأردن)', s: 'M', t: ['rawi', 'general', 'ideas'] },
  { d: '2027-06-05', n: 'ذكرى حرب 1967 (لحلقات راوي)', s: 'S', t: ['rawi'] },
  { d: '2027-06-06', n: 'رأس السنة الهجرية', s: 'S', t: ['sweets', 'shai', 'rawi'], approx: true },
  { d: '2027-06-09', n: 'الجلوس والجيش والثورة العربية (الأردن)', s: 'S', t: ['rawi'] },
  { d: '2027-07-15', n: 'نتائج التوجيهي (الأردن)', s: 'M', t: ['sweets'], approx: true },
  { d: '2027-08-20', n: 'العودة للمدارس', s: 'M', t: ['shai', 'sweets'], approx: true },
  { d: '2027-09-23', n: 'اليوم الوطني (السعودية)', s: 'L', t: ['sweets', 'shai', 'ideas'] },
  { d: '2027-10-01', n: 'يوم القهوة العالمي', s: 'S', t: ['shai'] },
  { d: '2027-10-05', n: 'يوم المعلم', s: 'S', t: ['shai', 'sweets'] },
  { d: '2027-10-15', n: 'موسم الرياض', s: 'M', t: ['sweets', 'shai'], approx: true },
  { d: '2027-11-26', n: 'الجمعة البيضاء', s: 'M', t: ['sweets'] },
  { d: '2027-12-31', n: 'رأس السنة 2028', s: 'S', t: ['sweets', 'shai', 'ideas'] }
];
// أيام قبل الموسم: [بدء الخطة، التصاميم جاهزة، الجدولة، آخر تذكير]
window.LEAD = { L: [42, 21, 14, 3], M: [21, 10, 5, 1], S: [5, 2, 1, 0] };
window.SIZE_NAME = { L: 'موسم كبير', M: 'متوسط', S: 'صغير' };

window.THEMES = {
  cinema: {
    name: 'استوديو سينمائي',
    vars: { bg: '#0A0B0F', bg1: '#12141B', bg2: '#1A1D27', bg3: '#232734', line: '#2B3040', text1: '#F3EFE8', text2: '#B4B8C4', text3: '#8A90A0', accent: '#FFB547', onAccent: '#1A1204', ok: '#5BD9A0', warn: '#FFC857', bad: '#FF6B6B', info: '#6EA8FF', dust: '#C9A97A' },
    w: { home: 'الاستوديو', tracks: 'المسارات', crew: 'الطاقم', ideas: 'الأفكار', digs: 'الحفريات',
      seasons: 'المواسم', stats: 'الأرقام', inbox: 'الإشعارات', settings: 'الإعدادات', today: 'أولويات اليوم',
      start: 'ابدأ', done: 'خلصت', postpone: 'أجّل', heavy: 'المشهد الصعب', you: 'يا مخرج', task: 'مهمة',
      scene: 'المشهد', take: 'لقطة', cut: 'كَت!', crewIdle: 'بالكواليس', crewBusy: 'عالمسرح', more: 'المزيد' }
  },
  calm: {
    name: 'ورق المونتاج (فاتح)',
    vars: { bg: '#E8DFD1', bg1: '#F1EADF', bg2: '#FBF7F1', bg3: '#EDE4D6', line: '#D9CDBB', text1: '#1E1B18', text2: '#4A433B', text3: '#6B6257', accent: '#B5651D', onAccent: '#FFF8EE', ok: '#2E8A5E', warn: '#9A6B00', bad: '#C23B3B', info: '#2F5FB3', dust: '#8C6A3E' },
    w: { home: 'الرئيسية', tracks: 'المسارات', crew: 'الموظفين', ideas: 'الأفكار', digs: 'المؤجّل من زمان',
      seasons: 'المواسم', stats: 'الأرقام', inbox: 'الإشعارات', settings: 'الإعدادات', today: 'أولويات اليوم',
      start: 'ابدأ', done: 'خلصت', postpone: 'أجّل', heavy: 'المهمة الثقيلة', you: 'يا بلال', task: 'مهمة',
      scene: 'اليوم', take: 'مهمة', cut: 'تمّت ✓', crewIdle: 'فاضي', crewBusy: 'شغّال', more: 'المزيد' }
  }
};

window.DEFAULT_SETTINGS = {
  theme: 'cinema', quiet: false, workerPaused: false, dailyRunCap: 25,
  notif: {
    morning: { on: true, time: '07:00' },
    evening: { on: true, time: '20:00' },
    night: { on: true, time: '23:00' },
    weekly: { on: true, time: '20:30' },
    monthly: { on: true, time: '09:00' },
    instant: { on: true }
  },
  team: []
};

// ملف بلال المهني (بيستعمله الطاقم كسياق)
window.PROFILE = 'بلال: مدير قسم إنتاج وتصميم، ومعه دبلوم مهني بالتسويق. ركن الحلويات: إشراف تسويق. شاي مرعي: تصاميم، وبدّه يتوجّه معهم للتسويق أكثر. بدّه يطوّر حاله بالتسويق.';
