# SmoovSign

מערכת חתימה דיגיטלית: https://smoovsign.com (האפליקציה: https://smoovsign.com/app.html).
האתר והאפליקציה עולים ב-GitHub Pages מהענף master. מסד הנתונים: Firebase `smoov-sign`.

## ניסיון ומנוי
- כל חשבון חדש מקבל 2 מסמכים לניסיון. מסמך = שליחה לחתימה, קישור לשיתוף, טופס או תבנית חדשה.
- מהמסמך השלישי צריך מנוי. הכפתורים נשארים במסך ופותחים חלון עם כפתור "להפעלת מנוי בוואצאפ" אל אלחי.
- האכיפה בשרת: `firestore.rules` (פונקציה `quotaOk`). מסמך חדש של בעל החשבון נשמר רק יחד עם העלאת `sendCount` באחד.
- חותמים, קישורי מילוי של תבנית וה-SDK לא נספרים. קישורי חתימה שכבר נשלחו עובדים תמיד.

### הפעלת מנוי (ידני, אין סליקה)
דורש gcloud מחובר בחשבון הבעלים של `smoov-sign`:

```
node scripts/activate.mjs <email>            # מפעיל מנוי (plan: full)
node scripts/activate.mjs <email> --status   # מסלול, מסמכים שנשלחו, טלפון
node scripts/activate.mjs <email> --off      # מחזיר לניסיון
```

המשתמש צריך להתחבר לאפליקציה פעם אחת לפני ההפעלה. אחרי ההפעלה הוא מרענן את הדף.

## הרשמה
- כניסה עם גוגל, ומיד אחריה מספר נייד (חובה) שנשמר ב-`smoov_users.phone`.
- וואצאפ על חשבון חדש (לאלחי ולנרשם) יוצא מהפונקציה `signupWelcome` בפרויקט timchuron (`app/functions/signup-welcome.js`).

## פריסה
- קוד האפליקציה: מיזוג ל-master. להעלות את מספר הגרסה ב-`app.html` (`app.js?v=..`) בכל שינוי.
- כללי Firestore: `firebase deploy --only firestore:rules --project smoov-sign`.
- אתר התדמית: `cd site-src && npm run build` (כותב ל-`index.html` ול-`lp/assets`).
