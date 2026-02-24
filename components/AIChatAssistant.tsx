
import React, { useState, useRef, useEffect } from 'react';
import { getProAssistantResponse } from '../services/geminiService';
import { ChatMessage, QueueItem } from '../types';

interface AIChatAssistantProps {
  queues: QueueItem[];
  isAdminMode?: boolean;
  onUpdateStatus?: (id: string, status: QueueItem['status'], channel?: string) => void;
}

const AIChatAssistant: React.FC<AIChatAssistantProps> = ({ queues, isAdminMode = false, onUpdateStatus }) => {
  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([
    { role: 'model', content: 'สวัสดีครับ ผมคือ Q-Master Assistant มีอะไรให้ช่วยเกี่ยวกับการจัดการคิวไหมครับ?' }
  ]);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages]);

  const handleSend = async () => {
    if (!input.trim() || isLoading) return;

    const userMsg = input;
    setInput('');
    setMessages(prev => [...prev, { role: 'user', content: userMsg }]);
    setIsLoading(true);

    const context = `สถานะปัจจุบัน: มีผู้รอ ${queues.filter(q => q.status === 'รอเรียก').length} ท่าน, กำลังตรวจ ${queues.filter(q => q.status === 'กำลังตรวจ').length} ท่าน. คิวทั้งหมด: ${JSON.stringify(queues.map(q => ({ ticket: q.ticketNumber, status: q.status, name: q.name })))}`;
    
    const response = await getProAssistantResponse(userMsg, context, isAdminMode);
    
    // จัดการ Function Calls ถ้ามี
    if (response.functionCalls && isAdminMode && onUpdateStatus) {
      for (const fc of response.functionCalls) {
        if (fc.name === 'updateQueueStatus') {
          const { ticketNumber, status, channel } = fc.args as any;
          const target = queues.find(q => q.ticketNumber === ticketNumber);
          if (target) {
            onUpdateStatus(target.id, status, channel);
            setMessages(prev => [...prev, { 
              role: 'model', 
              content: `ดำเนินการสำเร็จ: ${status === 'กำลังตรวจ' ? 'เรียกคิว' : 'อัปเดตคิว'} ${ticketNumber} ${channel ? `ไปที่ช่อง ${channel}` : ''}` 
            }]);
          } else {
            setMessages(prev => [...prev, { role: 'model', content: `ขออภัย ไม่พบคิวหมายเลข ${ticketNumber} ครับ` }]);
          }
        }
      }
    }

    if (response.text) {
      setMessages(prev => [...prev, { role: 'model', content: response.text || '' }]);
    }
    
    setIsLoading(false);
  };

  return (
    <div className="fixed bottom-6 right-6 z-50 flex flex-col items-end">
      {isOpen && (
        <div className="w-80 sm:w-96 h-[500px] bg-white rounded-2xl shadow-2xl border border-slate-200 flex flex-col mb-4 overflow-hidden animate-in fade-in slide-in-from-bottom-4 duration-300">
          <div className={`p-4 text-white flex justify-between items-center ${isAdminMode ? 'bg-indigo-900' : 'bg-slate-900'}`}>
            <div className="flex items-center gap-3">
              <i className={`fas ${isAdminMode ? 'fa-user-shield text-indigo-400' : 'fa-headset text-blue-400'}`}></i>
              <div>
                <h3 className="font-bold text-sm">{isAdminMode ? 'Admin Command Center' : 'Q-Master Support'}</h3>
                <p className="text-[10px] text-slate-400">{isAdminMode ? 'จัดการคิวด้วยคำสั่งเสียง/ข้อความ' : 'สอบถามข้อมูลคิวและบริการ'}</p>
              </div>
            </div>
            <button onClick={() => setIsOpen(false)} className="text-slate-400 hover:text-white transition">
              <i className="fas fa-times"></i>
            </button>
          </div>

          <div ref={scrollRef} className="flex-1 overflow-y-auto p-4 space-y-4 bg-slate-50">
            {messages.map((msg, idx) => (
              <div key={idx} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                <div className={`max-w-[85%] p-3 rounded-xl text-sm ${
                  msg.role === 'user' 
                    ? 'bg-blue-600 text-white rounded-tr-none' 
                    : 'bg-white border border-slate-200 text-slate-800 rounded-tl-none shadow-sm'
                }`}>
                  {msg.content}
                </div>
              </div>
            ))}
            {isLoading && (
              <div className="flex justify-start">
                <div className="bg-white border border-slate-200 p-3 rounded-xl rounded-tl-none shadow-sm flex items-center gap-2">
                  <div className="w-1.5 h-1.5 bg-blue-500 rounded-full animate-pulse"></div>
                  <div className="w-1.5 h-1.5 bg-blue-500 rounded-full animate-pulse delay-75"></div>
                  <div className="w-1.5 h-1.5 bg-blue-500 rounded-full animate-pulse delay-150"></div>
                  <span className="text-[10px] text-slate-400 font-bold uppercase tracking-widest ml-2">Thinking</span>
                </div>
              </div>
            )}
          </div>

          <div className="p-3 bg-white border-t border-slate-100 flex gap-2">
            <input 
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleSend()}
              placeholder={isAdminMode ? "เช่น 'เรียก GN-103 ไปช่อง 2'..." : "สอบถามข้อมูล..."}
              className="flex-1 text-sm bg-slate-100 border border-slate-200 rounded-lg px-3 py-2 focus:ring-2 focus:ring-blue-500 outline-none"
            />
            <button 
              onClick={handleSend}
              disabled={isLoading}
              className={`w-10 h-10 text-white rounded-lg flex items-center justify-center transition disabled:opacity-50 ${isAdminMode ? 'bg-indigo-700 hover:bg-indigo-800' : 'bg-slate-900 hover:bg-slate-800'}`}
            >
              <i className="fas fa-paper-plane text-sm"></i>
            </button>
          </div>
        </div>
      )}

      <button 
        onClick={() => setIsOpen(!isOpen)}
        className={`flex items-center gap-3 px-6 py-3 rounded-full shadow-lg transition-all active:scale-95 border border-white/10 ${isAdminMode ? 'bg-indigo-900 text-white' : 'bg-slate-900 text-white'}`}
      >
        <i className={`fas ${isAdminMode ? 'fa-microphone-alt' : 'fa-headset'}`}></i>
        <span className="font-bold text-sm">{isAdminMode ? 'Admin Voice Command' : 'AI Assistant'}</span>
        {isAdminMode && <span className="flex h-2 w-2 rounded-full bg-indigo-400 animate-ping"></span>}
      </button>
    </div>
  );
};

export default AIChatAssistant;
