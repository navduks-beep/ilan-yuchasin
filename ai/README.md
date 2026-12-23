# עיבוד תמונות במכשיר עצמו

הקבצים כאן נטענים רק כשפותחים את עורך התמונות, ורצים בדפדפן. שום תמונה לא נשלחת לשרת.

- `ort.mjs`, `run.bin`: ONNX Runtime Web 1.31.1, Microsoft, רישיון MIT
- `face.bin`: YuNet, מציאת פנים, Shiqi Yu, רישיון BSD-3-Clause
- `person.bin`: Selfie Segmentation של Google MediaPipe, הומר ל-ONNX, רישיון Apache 2.0
- `cut.bin`: MODNet, הפרדת אדם מהרקע, Zhanghan Ke ואחרים, רישיון Apache 2.0
- `hat.bin`: U²-Net (הגרסה הקטנה), Xuebin Qin ואחרים, רישיון Apache 2.0

קבצי `bin` דחוסים ב-gzip. במודלים נשמר כל משקל גדול בבית אחד, עם מקדם לכל ערוץ. הפירוק נמצא ב-`js/ai.js`.
הנוסח המלא של הרישיונות נמצא ב-`LICENSES.txt`.
