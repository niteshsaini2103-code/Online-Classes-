import { X } from 'lucide-react';
import type { Language } from '../types.ts';

interface SetupGuideModalProps {
  lang: Language;
  onClose: () => void;
}

export function SetupGuideModal({ lang, onClose }: SetupGuideModalProps) {
  const sections =
    lang === 'hi'
      ? [
          {
            title: '1. अकाउंट बनाएँ और लॉगिन करें',
            body: 'होम पेज पर Login या Create Account चुनें। आप पासवर्ड या OTP दोनों से लॉगिन कर सकते हैं। ऊपर दिए गए बटन से कभी भी हिन्दी या अंग्रेज़ी (EN) भाषा बदल सकते हैं।',
          },
          {
            title: '2. शिक्षक (Teacher) कैसे उपयोग करें',
            body: 'अकाउंट सत्यापित होने के बाद कक्षा बनाएँ और छात्रों को 6-अक्षर का क्लास कोड या इनवाइट लिंक भेजें। Join Requests से छात्रों को मंजूरी दें। लाइव क्लास के दौरान Waiting Room से छात्रों को प्रवेश दें, Mute All, Lock Class, Remove User, स्क्रीन शेयर, व्हाइटबोर्ड, पोल और Attendance रिपोर्ट (CSV सहित) का उपयोग करें।',
          },
          {
            title: '3. छात्र (Student) कैसे उपयोग करें',
            body: 'क्लास कोड डालकर कक्षा से जुड़ने का अनुरोध भेजें। शिक्षक की मंजूरी के बाद टाइमटेबल में कक्षा दिखने लगेगी। लाइव क्लास में हाथ उठाएँ (Raise Hand), ग्रुप चैट में प्रश्न पूछें, पोल में वोट दें और Attendance टैब में अपनी उपस्थिति व अंक देखें। यदि उम्र 18 से कम है, तो अपना Parent Link Code अभिभावक को दें।',
          },
          {
            title: '4. अभिभावक (Parent) कैसे उपयोग करें',
            body: 'छात्र के डैशबोर्ड में दिखने वाला Parent Link Code डालकर बच्चा जोड़ें। यहाँ से आप बच्चे के लिए लाइव क्लास की अनुमति (Consent) दे सकते हैं या वापस ले सकते हैं। साथ ही उपस्थिति, अंक और फीस की स्थिति देख सकते हैं और शिकायत या सुरक्षा रिपोर्ट भेज सकते हैं।',
          },
          {
            title: '5. सुरक्षा नियम',
            body: 'शिक्षक और छात्र के बीच कोई निजी चैट नहीं है—चैट पूरी कक्षा के लिए होती है। 18 से कम उम्र के छात्रों को लाइव क्लास के लिए अभिभावक की अनुमति जरूरी है, और रिकॉर्डिंग तभी शुरू होती है जब कक्षा में मौजूद सभी लोग सहमति दें।',
          },
        ]
      : [
          {
            title: '1. Create an account & log in',
            body: 'Choose Login or Create Account on the home screen. You can sign in using either a Password or OTP, and switch between English (EN) and Hindi (हिन्दी) anytime from the top bar.',
          },
          {
            title: '2. For Teachers',
            body: 'Once your account is verified, create a class and share its 6-character code or invite link with students. Approve join requests, then start a live class. Inside the live room, admit students from the Waiting Room, use Mute All, Lock Class, Remove User, Screen Share, Whiteboard, Polls, and export Attendance as CSV. You can also record student marks under the Attendance tab.',
          },
          {
            title: '3. For Students',
            body: 'Enter your teacher’s 6-character class code to request to join. Once approved, open the class from your timetable when it is live. Raise your hand, use group class chat, vote in polls, and track your attendance and marks. If you are under 18, share your Parent Link Code with your parent so they can approve live classes.',
          },
          {
            title: '4. For Parents (View Only)',
            body: 'Link your child using the Parent Link Code shown inside their Student dashboard. Approve or withdraw parental consent for live classes, view attendance, marks, and fee status, and submit complaints or safety reports.',
          },
          {
            title: '5. Safety rules to know',
            body: 'There is no private teacher-student chat—all messages are visible to the whole class. Students under 18 need parental consent before joining live classes, and class recording only starts when every participant agrees.',
          },
        ];

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-2xl max-w-2xl w-full max-h-[85vh] overflow-y-auto p-6 sm:p-8 space-y-5 shadow-xl">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-xl font-bold text-slate-900">
              {lang === 'hi'
                ? 'Abstraction classes का उपयोग कैसे करें'
                : 'How to Use Abstraction classes'}
            </h2>
            <p className="text-sm text-slate-500 mt-1">
              {lang === 'hi'
                ? 'आसान कदम।'
                : 'Simple steps for using the app.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
            aria-label="Close guide"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="divide-y divide-slate-100">
          {sections.map((s) => (
            <div key={s.title} className="py-4 space-y-1.5">
              <h3 className="text-sm font-semibold text-slate-900">{s.title}</h3>
              <p className="text-sm text-slate-600 leading-relaxed">{s.body}</p>
            </div>
          ))}
        </div>

        <div className="pt-2 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-5 py-2 rounded-xl bg-[#0f766e] hover:bg-[#115e59] text-white text-sm font-semibold"
          >
            {lang === 'hi' ? 'समझ गया' : 'Got it'}
          </button>
        </div>
      </div>
    </div>
  );
}
