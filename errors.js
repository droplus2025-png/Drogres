// Engine error code -> Arabic message shown to the user.
const AR = {
  BAD_CODE: 'كلمة المرور غير صحيحة', BAD_CURRENT_CODE: 'كلمة المرور الحالية غير صحيحة', WEAK_CODE: 'كلمة المرور قصيرة (4 أحرف على الأقل)', CODE_TAKEN: 'كلمة المرور مستعملة',
  PERMISSION_DENIED: 'غير مسموح لحسابك', BELOW_COST: 'بيع بأقل من التكلفة', CUSTOMER_REQUIRED: 'الاسم والهاتف إلزاميان عند الدين',
  HOLD_FULL: 'يوجد 3 فواتير معلّقة: استدعِ إحداها أو احذفها أولاً', HOLD_EMPTY: 'السلة فارغة', LOGIN_LOCKED: 'محاولات خاطئة كثيرة، انتظر دقيقة ثم أعد المحاولة',
  NAME_REQUIRED: 'الاسم مطلوب', TRADE_REQUIRED: 'الحرفة مطلوبة', DUPLICATE_PHONE: 'هذا الرقم موجود في القائمة', NOT_FOUND: 'غير موجود',
  PHONE_REQUIRED: 'رقم الهاتف مطلوب (6 أرقام على الأقل)', OVERPAYMENT: 'المبلغ أكبر من المستحق', UNKNOWN_PRODUCT: 'منتج غير معروف', EMPTY_CART: 'السلة فارغة',
  PRODUCT_EXISTS: 'هذا المنتج موجود', SKU_TAKEN: 'هذا الرقم مستعمل', BAD_NUMBER: 'رقم غير صالح', TOO_MANY_DECIMALS: 'عدد الخانات العشرية أكثر من المسموح',
  RETURN_EXCEEDS: 'الكمية أكبر من المباعة', STOCK_INSUFFICIENT: 'المخزون لا يكفي', NOT_SETUP: 'لم يتم إنشاء حساب المالك بعد', ALREADY_SETUP: 'حساب المالك موجود',
  CHECK_FAILED: 'خطأ في توازن الأرقام، لم تُحفظ العملية', BAD_BACKUP: 'ملف النسخة الاحتياطية غير صالح', BACKUP_CORRUPT: 'الملف تالف أو معدَّل يدوياً، ورُفض حمايةً للبيانات',
  DETAIL_TOTAL_MISMATCH: 'يجب توزيع المبلغ كاملاً على المنتجات', ALREADY_DETAILED: 'تمت إضافة تفاصيل هذه الفاتورة من قبل', HAS_RETURNS: 'لا يمكن تفصيل فاتورة تم إرجاعها',
  MAIN_DEVICE_ONLY: 'هذه العملية من الجهاز الرئيسي فقط', BAD_UNIT: 'وحدة الزمن غير معروفة', BAD_VOICE_LANG: 'لغة الميكروفون غير معروفة', BAD_TIMEZONE: 'المنطقة الزمنية غير معروفة',
  BAD_COUNTRY_CODE: 'مفتاح الدولة: أرقام فقط', BAD_CATEGORY: 'الصنف رقم واحد من 0 إلى 9', BAD_SKU: 'الكود = رقم الصنف + رقم المنتج (1، 2، 3…)',
  BAD_PARENT: 'هذه الفاتورة لا تقبل هذه العملية', CANNOT_ALLOCATE: 'تعذّر توزيع المبلغ على هذه الكميات', INVOICE_NOT_FOUND: 'الفاتورة غير موجودة',
  BAD_APPROVAL_CODE: 'رمز الاعتماد غير صحيح', NO_APPROVAL_CODE: 'لم يضع المالك رمز اعتماد بعد', NOT_APPROVABLE: 'هذه الصلاحية لا تقبل الاعتماد',
  UNKNOWN_SETTING: 'إعداد غير معروف', BAD_LAYOUT: 'اختيار غير صالح', BAD_CATEGORIES: 'أسماء الأصناف: حتى 30 حرفاً', STOCK_HAS_HISTORY: 'توجد فواتير مرتبطة بالمنتجات: صفّر العمليات أولاً',
  // cloud / subscription (server answers)
  FEATURE_LOCKED: 'انتهى الشهر المجاني: واتساب والإدخال الصوتي يحتاجان اشتراكاً (كود اشتراك من الإدارة)',
  SUBSCRIPTION_REQUIRED: 'المزامنة تحتاج اشتراكاً: فعّل كود اشتراك من الإدارة', BAD_LICENSE_CODE: 'كود الاشتراك غير صحيح أو مستعمل', TOO_MANY_ATTEMPTS: 'محاولات كثيرة، أعد المحاولة بعد ساعة',
  UNAUTHORIZED: 'هذا الجهاز غير مرخّص', BAD_LINK_CODE: 'رمز الربط غير صحيح أو منتهي',
};
// what the SERVER said, by error kind (see cloud/errors.js)
const KIND = { badcode: 'رمز الربط غير صحيح أو منتهي أو مستعمل', revoked: 'هذا الجهاز غير مرتبط أو تم فصله', network: 'لا يوجد اتصال بالإنترنت', subscription: AR.SUBSCRIPTION_REQUIRED,
  quota: 'تجاوز المتجر حد التخزين المسموح', rate: 'طلبات كثيرة، أعد المحاولة لاحقاً', badlicense: AR.BAD_LICENSE_CODE, attempts: AR.TOO_MANY_ATTEMPTS,
  main_only: AR.MAIN_DEVICE_ONLY, is_main: 'هذا الجهاز هو الرئيسي', input: 'مدخلات غير صالحة', epoch: 'أُعيدت تهيئة المتجر: ستُحمَّل البيانات من جديد', server: 'تعذّر الاتصال بالخادم' };
export const errText = (e) => KIND[e?.kind] || AR[e?.code] || AR[e?.message] || e?.message || 'حدث خطأ';
