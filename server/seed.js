'use strict';

/**
 * داده نمونه برای نمایش اولیه داشبورد — فقط برای کاربری که هیچ داده‌ای ندارد.
 * همهٔ تاریخ‌ها نسبت به لحظهٔ اجرا ساخته می‌شوند تا داشبورد همیشه «زنده» باشد.
 */
function seedDemo(db, user, ctx) {
  const { uid, ACCOUNTS, uniqueGroupCode } = ctx;

  const now = new Date();
  const at = (dayOffset, hour, minute = 0) => {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + dayOffset, hour, minute, 0, 0);
    return d.toISOString();
  };
  const dateStr = (dayOffset) => {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + dayOffset);
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  };

  const insertGroup = db.prepare('INSERT INTO task_groups (id,user_id,name,color,icon,sort_order,created_at) VALUES (?,?,?,?,?,?,?)');
  const insertTask = db.prepare(`INSERT INTO tasks (id,user_id,group_id,title,notes,deadline,priority,status,pinned,repeat_rule,repeat_end,contact_id,reminder_minutes,sort_order,created_at,updated_at,completed_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  const insertContact = db.prepare(`INSERT INTO contacts (id,user_id,company,name,position,types,keywords,start_date,birth_date,commission_percent,phones,addresses,notes,commissions,created_at,updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  const insertDoc = db.prepare('INSERT INTO documents (id,user_id,number,date,description,contact_id,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)');
  const insertEntry = db.prepare('INSERT INTO entries (id,doc_id,user_id,account,side,amount,description,created_at) VALUES (?,?,?,?,?,?,?,?)');

  db.exec('BEGIN IMMEDIATE');
  try {
    /* ── گروه‌های کار ── */
    const gWork = uid(), gPersonal = uid(), gFinance = uid(), gHealth = uid();
    [
      [gWork, 'کاری', '#0f6b57', 'briefcase', 1],
      [gPersonal, 'شخصی', '#7c5cbf', 'user-round', 2],
      [gFinance, 'مالی', '#e08a2e', 'wallet', 3],
      [gHealth, 'سلامت', '#2f8f6b', 'heart', 4]
    ].forEach(([id, name, color, icon, order]) => insertGroup.run(id, user.id, name, color, icon, order, at(-30, 9)));

    /* ── اشخاص ── */
    const contactRows = [
      {
        company: 'آرمان تجارت', name: 'رضا رضایی', position: 'مدیرعامل', types: ['مشتری', 'شریک'],
        keywords: ['قرارداد', 'پروژه'], start: dateStr(-200), birth: dateStr(20), pct: 2.5,
        phones: ['09123456789', '02188776655'], addresses: ['تهران، خیابان ولیعصر، برج آرمان، طبقه ۱۲'],
        notes: ['علاقه‌مند به گزارش‌های ماهانه خلاصه', 'بهتر است تماس‌ها بعد از ساعت ۱۰ صبح باشد'],
        commissions: [{ title: 'پورسانت قرارداد سالانه', amount: 18500000, date: dateStr(-20), note: 'تسویه شد' }]
      },
      {
        company: 'استودیو نارین', name: 'سارا محمدی', position: 'مدیر خلاقیت', types: ['همکار'],
        keywords: ['طراحی', 'برندینگ'], start: dateStr(-120), birth: dateStr(5), pct: 0,
        phones: ['09351234567'], addresses: ['تهران، جردن، کوچه نارین، پلاک ۸'],
        notes: ['طراح رابط کاربری پروژه داشبورد'], commissions: []
      },
      {
        company: 'پخش آفتاب', name: 'امیر حسینی', position: 'مدیر فروش', types: ['تأمین‌کننده'],
        keywords: ['کالا', 'عمده‌فروشی'], start: dateStr(-300), birth: dateStr(60), pct: 1.5,
        phones: ['09121112233', '02166554433'], addresses: ['کرج، شهرک صنعتی بهارستان، سالن ۳'],
        notes: ['شرایط تسویه ۳۰ روزه'], commissions: [{ title: 'پورسانت خرید تابستان', amount: 4200000, date: dateStr(-40), note: '' }]
      },
      {
        company: 'کلینیک نیلا', name: 'مریم کریمی', position: 'مدیر اداری', types: ['مشتری'],
        keywords: ['خدمات', 'پشتیبانی'], start: dateStr(-80), birth: dateStr(-10), pct: 0,
        phones: ['09199887766'], addresses: ['اصفهان، خیابان چهارباغ بالا، ساختمان نیلا'],
        notes: ['قرارداد پشتیبانی سالانه'], commissions: []
      },
      {
        company: 'گروه صنعتی پارس', name: 'حسین احمدی', position: 'مدیر بازرگانی', types: ['مشتری', 'تأمین‌کننده'],
        keywords: ['صنعتی', 'قرارداد'], start: dateStr(-400), birth: dateStr(90), pct: 2,
        phones: ['09133334455'], addresses: ['تبریز، شهرک صنعتی قراملک، خیابان ۵'],
        notes: ['مشتری کلیدی؛ جلسات فصلی'], commissions: []
      },
      {
        company: 'فروشگاه آنلاین دیبا', name: 'نگار موسوی', position: 'بنیان‌گذار', types: ['مشتری'],
        keywords: ['فروش آنلاین', 'همکاری'], start: dateStr(-45), birth: dateStr(12), pct: 3,
        phones: ['09301112233'], addresses: ['شیراز، بلوار زند، مجتمع دیبا'],
        notes: ['نیاز به اتصال درگاه پرداخت'], commissions: []
      },
      {
        company: 'حمل‌ونقل سریع', name: 'علی نادری', position: 'مدیر عملیات', types: ['پیمانکار'],
        keywords: ['حمل و نقل', 'لجستیک'], start: dateStr(-150), birth: dateStr(45), pct: 0,
        phones: ['09144445566'], addresses: ['تهران، بزرگراه آزادگان، پایانه بار'],
        notes: ['ارسال‌های فوری در همان روز'], commissions: []
      },
      {
        company: 'دفتر معماری کاج', name: 'فاطمه قاسمی', position: 'معمار ارشد', types: ['همکار'],
        keywords: ['معماری', 'طراحی داخلی'], start: dateStr(-60), birth: dateStr(30), pct: 0,
        phones: ['09155556677'], addresses: ['تهران، سعادت‌آباد، میدان کاج'],
        notes: [], commissions: []
      }
    ];
    const cIds = {};
    contactRows.forEach((c, i) => {
      const id = uid(); cIds[c.name] = id;
      insertContact.run(id, user.id, c.company, c.name, c.position, JSON.stringify(c.types), JSON.stringify(c.keywords),
        c.start, c.birth, c.pct, JSON.stringify(c.phones), JSON.stringify(c.addresses), JSON.stringify(c.notes),
        JSON.stringify(c.commissions), at(-50 + i, 10), at(-10 + i, 12));
    });

    /* ── کارها ── */
    const taskRows = [
      ['جلسه هفتگی تیم محصول', 'بررسی بک‌لاگ اسپرینت و تعیین اولویت‌های هفته', at(0, 10), 'high', 'open', 1, 'weekly', gWork, null, 30],
      ['تماس با آقای رضایی برای پیگیری قرارداد', 'ارسال پیش‌فاکتور و هماهنگی جلسه امضا', at(0, 14, 30), 'urgent', 'open', 0, '', gWork, 'رضا رضایی', 15],
      ['ارسال فاکتور پروژه آرمان', 'فاکتور شماره ۱۴۰۵-۸۲ برای آقای رضایی ارسال شود', at(0, 17), 'normal', 'open', 0, '', gFinance, 'رضا رضایی', 30],
      ['خرید هدیه تولد سارا', 'یک کتاب طراحی و یک گلدان کوچک', at(1, 18), 'low', 'open', 0, '', gPersonal, 'سارا محمدی', 60],
      ['ورزش صبحگاهی', '۴۰ دقیقه پیاده‌روی تند در پارک', at(1, 7), 'normal', 'open', 0, 'daily', gHealth, null, 10],
      ['بررسی گزارش سود و زیان ماهانه', 'مقایسه درآمد و هزینه‌ها با ماه گذشته', at(2, 11), 'high', 'open', 0, '', gFinance, null, 60],
      ['تمدید دامنه و هاست سایت', 'پرداخت سالانه و بررسی گواهی SSL', at(3, 9, 30), 'normal', 'open', 0, '', gFinance, null, 60],
      ['جلسه ارائه طرح به سرمایه‌گذار', 'آماده‌سازی ارائه ۱۰ دقیقه‌ای و اعداد کلیدی', at(5, 16), 'urgent', 'open', 1, '', gWork, null, 120],
      ['تسویه حساب با تأمین‌کننده', 'پرداخت مانده حساب پخش آفتاب', at(-1, 12), 'high', 'open', 0, '', gFinance, 'امیر حسینی', 30],
      ['نتیجه آزمایش سالانه', 'دریافت پاسخ آزمایشگاه و بررسی با پزشک', at(-2, 9), 'normal', 'open', 0, '', gHealth, null, 60],
      ['به‌روزرسانی رزومه و نمونه‌کارها', 'افزودن پروژه داشبورد یادآور', at(8, 20), 'normal', 'open', 0, '', gPersonal, null, 60],
      ['پرداخت اجاره دفتر', 'اجاره ماه جاری به مبلغ ۴۵ میلیون تومان', at(10, 10), 'high', 'open', 0, 'monthly', gFinance, null, 120],
      ['مطالعه کتاب اثر مرکب', 'هر شب ۲۰ صفحه', null, 'low', 'open', 0, 'daily', gPersonal, null, 30],
      ['برنامه‌ریزی سفر پایان سال', 'بررسی مقصد، بلیط و اقامتگاه', null, 'normal', 'open', 0, '', gPersonal, null, 60],
      ['ارسال گزارش فروش هفتگی', 'گزارش به مدیرعامل ارسال شد', at(-1, 16), 'normal', 'done', 0, 'weekly', gWork, null, 30],
      ['جلسه با تیم طراحی', 'بازبینی نمونه‌های اولیه رابط کاربری', at(-2, 11), 'normal', 'done', 0, '', gWork, 'سارا محمدی', 30],
      ['خرید لوازم اداری', 'کاغذ، پوشه و کارتریج چاپگر', at(-3, 13), 'low', 'done', 0, '', gWork, null, 30],
      ['پیگیری وصول چک', 'چک شرکت پارس وصول و به حساب واریز شد', at(-5, 10), 'high', 'done', 0, '', gFinance, 'حسین احمدی', 60]
    ];
    taskRows.forEach((t, i) => {
      const [title, notes, deadline, priority, status, pinned, repeat, groupId, contactName, reminder] = t;
      const created = at(-6 + Math.floor(i / 3), 8 + (i % 5));
      insertTask.run(uid(), user.id, groupId, title, notes, deadline, priority, status, pinned, repeat, null,
        contactName ? cIds[contactName] : null, reminder, i, created, at(-1, 12), status === 'done' ? at(-1, 16) : null);
    });

    /* ── اسناد حسابداری ── */
    const docs = [
      [dateStr(-150), 'آورده نقدی مالک به حساب شرکت', null, [['asset.bank', 'debit', 500000000, 'واریز به حساب بانک'], ['equity.capital', 'credit', 500000000, 'سرمایه اولیه']]],
      [dateStr(-120), 'خرید تجهیزات دفتر', null, [['asset.equipment', 'debit', 120000000, 'میز، صندلی و تجهیزات'], ['asset.bank', 'credit', 120000000, 'پرداخت از بانک']]],
      [dateStr(-100), 'خرید موجودی کالا', 'امیر حسینی', [['asset.inventory', 'debit', 180000000, 'خرید کالا'], ['asset.bank', 'credit', 180000000, 'پرداخت به تأمین‌کننده']]],
      [dateStr(-70), 'فروش محصولات', null, [['asset.bank', 'debit', 240000000, 'دریافت وجه'], ['income.sales', 'credit', 240000000, 'درآمد فروش']]],
      [dateStr(-68), 'بهای تمام‌شده کالای فروش‌رفته', null, [['expense.purchase', 'debit', 120000000, 'خروج موجودی'], ['asset.inventory', 'credit', 120000000, 'کاهش موجودی']]],
      [dateStr(-60), 'پرداخت اجاره دفتر', null, [['expense.rent', 'debit', 45000000, 'اجاره دوماهه'], ['asset.bank', 'credit', 45000000, 'پرداخت از بانک']]],
      [dateStr(-45), 'پرداخت حقوق و دستمزد', null, [['expense.salary', 'debit', 85000000, 'حقوق ماه گذشته'], ['asset.bank', 'credit', 85000000, 'واریز به حساب کارکنان']]],
      [dateStr(-35), 'صورتحساب خدمات مشاوره', 'رضا رضایی', [['asset.ar', 'debit', 90000000, 'مطالبات از آرمان تجارت'], ['income.service', 'credit', 90000000, 'درآمد مشاوره']]],
      [dateStr(-30), 'هزینه تبلیغات آنلاین', null, [['expense.marketing', 'debit', 18000000, 'کمپین معرفی محصول'], ['asset.bank', 'credit', 18000000, 'پرداخت از بانک']]],
      [dateStr(-20), 'دریافت بخشی از مطالبات', 'رضا رضایی', [['asset.bank', 'debit', 55000000, 'وصول مطالبات'], ['asset.ar', 'credit', 55000000, 'کاهش مطالبات']]],
      [dateStr(-15), 'قبوض آب، برق و اینترنت', null, [['expense.utilities', 'debit', 6500000, 'قبوض دوره'], ['asset.bank', 'credit', 6500000, 'پرداخت از بانک']]],
      [dateStr(-10), 'فروش محصولات', null, [['asset.bank', 'debit', 95000000, 'دریافت وجه'], ['income.sales', 'credit', 95000000, 'درآمد فروش']]],
      [dateStr(-8), 'دریافت وام بانکی', null, [['asset.bank', 'debit', 150000000, 'واریز وام'], ['liability.loan', 'credit', 150000000, 'تسهیلات بانکی']]],
      [dateStr(-5), 'پرداخت به تأمین‌کننده', 'امیر حسینی', [['liability.ap', 'debit', 40000000, 'تسویه بخشی از بدهی'], ['asset.bank', 'credit', 40000000, 'پرداخت از بانک']]],
      [dateStr(-4), 'خرید نسیه موجودی کالا', 'امیر حسینی', [['asset.inventory', 'debit', 60000000, 'خرید کالا'], ['liability.ap', 'credit', 60000000, 'بدهی به تأمین‌کننده']]],
      [dateStr(-3), 'برداشت شخصی مالک', null, [['equity.drawings', 'debit', 20000000, 'برداشت مالک'], ['asset.bank', 'credit', 20000000, 'پرداخت از بانک']]],
      [dateStr(-2), 'هزینه حمل و نقل', null, [['expense.transport', 'debit', 7200000, 'ارسال سفارش‌ها'], ['asset.bank', 'credit', 7200000, 'پرداخت از بانک']]],
      [dateStr(-1), 'درآمد مشاوره پروژه دیبا', 'نگار موسوی', [['asset.bank', 'debit', 45000000, 'دریافت وجه'], ['income.service', 'credit', 45000000, 'درآمد مشاوره']]]
    ];
    docs.forEach((d, i) => {
      const [date, description, contactName, entries] = d;
      const docId = uid();
      insertDoc.run(docId, user.id, i + 1, date, description, contactName ? cIds[contactName] : null, at(-150 + i * 8, 10), at(-150 + i * 8, 10));
      entries.forEach(([account, side, amount, desc]) => {
        if (!ACCOUNTS.some(a => a.code === account)) throw new Error('unknown demo account ' + account);
        insertEntry.run(uid(), docId, user.id, account, side, amount, desc, at(-150 + i * 8, 10));
      });
    });

    /* ── گروه شبکه نمونه ── */
    const groupId = uid();
    const code = uniqueGroupCode('');
    const nowIso = now.toISOString();
    db.prepare('INSERT INTO net_groups (id,code,name,icon,color,created_by,created_at) VALUES (?,?,?,?,?,?,?)')
      .run(groupId, code, 'تیم محصول یادآور', 'users', '#0f6b57', user.id, at(-12, 9));

    const saraId = 'demo-sara-' + user.id.slice(0, 8);
    const amirId = 'demo-amir-' + user.id.slice(0, 8);
    db.prepare('INSERT OR IGNORE INTO users (id,name,color,created_at,last_seen_at) VALUES (?,?,?,?,?)').run(saraId, 'سارا محمدی', '#7c5cbf', at(-12, 9), at(-1, 18));
    db.prepare('INSERT OR IGNORE INTO users (id,name,color,created_at,last_seen_at) VALUES (?,?,?,?,?)').run(amirId, 'امیر رضایی', '#e08a2e', at(-12, 9), at(-1, 17));

    const addMember = db.prepare('INSERT INTO net_members (group_id,user_id,display_name,role,joined_at) VALUES (?,?,?,?,?)');
    addMember.run(groupId, user.id, user.name, 'owner', at(-12, 9));
    addMember.run(groupId, saraId, 'سارا محمدی', 'member', at(-12, 9, 10));
    addMember.run(groupId, amirId, 'امیر رضایی', 'member', at(-12, 9, 20));

    const msgs = [
      [saraId, 'سارا محمدی', 'سلام بچه‌ها 👋 نسخه جدید داشبورد آماده تست شده.', -26 * 60],
      [amirId, 'امیر رضایی', 'عالیه! من بخش گزارش‌ها رو چک کردم، فقط نمودار هزینه‌ها رو یه نگاه بنداز.', -25 * 60],
      [user.id, user.name, 'ممنون، تا آخر امروز اصلاحش می‌کنم.', -24 * 60],
      [saraId, 'سارا محمدی', 'جلسه فردا ساعت ۱۰ برگزار می‌شه؛ لینکش رو همین‌جا می‌فرستم.', -180],
      [amirId, 'امیر رضایی', 'من هم تسک‌های شبکه رو به‌روز کردم.', -140],
      [saraId, 'سارا محمدی', 'کسی ایده‌ای برای ویجت جدید داشبورد داره؟', -75],
      [user.id, user.name, 'یه ویجت خلاصه مالی اضافه می‌کنم که خیلی کاربردی باشه.', -50],
      [saraId, 'سارا محمدی', 'موافقم! 👌', -25]
    ];
    const addMsg = db.prepare('INSERT INTO net_messages (id,group_id,user_id,sender_name,text,kind,created_at) VALUES (?,?,?,?,?,?,?)');
    msgs.forEach(([uid_, name, text, minutesAgo]) => {
      addMsg.run(uid(), groupId, uid_, name, text, 'text', new Date(now.getTime() + minutesAgo * 60000).toISOString());
    });
    db.prepare('INSERT OR REPLACE INTO net_reads (group_id,user_id,last_read_at) VALUES (?,?,?)')
      .run(groupId, user.id, new Date(now.getTime() - 90 * 60000).toISOString());

    const addNetTask = db.prepare(`INSERT INTO net_tasks (id,group_id,title,notes,deadline,owner_id,owner_name,assignee_id,assignee_name,status,urgent,pinned,created_at,completed_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
    addNetTask.run(uid(), groupId, 'آماده‌سازی نسخه ۱.۰ برای انتشار', 'چک‌لیست نهایی انتشار', at(2, 18), user.id, user.name, saraId, 'سارا محمدی', 'open', 1, 1, at(-2, 9), null);
    addNetTask.run(uid(), groupId, 'بازبینی متن راهنمای کاربری', '', at(3, 12), saraId, 'سارا محمدی', amirId, 'امیر رضایی', 'open', 0, 0, at(-1, 10), null);
    addNetTask.run(uid(), groupId, 'تست شبکه و چت گروهی', '', at(-1, 16), amirId, 'امیر رضایی', user.id, user.name, 'done', 0, 0, at(-3, 11), at(-1, 15));

    db.exec('COMMIT');
    return {
      taskGroups: 4, tasks: taskRows.length, contacts: contactRows.length, documents: docs.length,
      netGroup: { id: groupId, code, name: 'تیم محصول یادآور' }
    };
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch (_) { /* ignore */ }
    throw err;
  }
}

module.exports = { seedDemo };
