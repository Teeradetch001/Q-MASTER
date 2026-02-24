
import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { QueueItem, ServiceType, AppView } from './types';
import QueueCard from './components/QueueCard';
import AIChatAssistant from './components/AIChatAssistant';
import { getQuickSummary, parseBookingRequest, saveToGoogleSheet, fetchQueuesFromSheet, speakQueue } from './services/geminiService';

const SERVICES: ServiceType[] = [
  'ตรวจโรคทั่วไป', 'ทำฟัน', 'ตรวจสายตา', 'ฉีดวัคซีน', 
  'ฉุกเฉิน', 'เจาะเลือด', 'รับยา', 'ชำระเงิน', 'ปรึกษาเภสัชกร'
];

const LOCKED_WEBHOOK_URL = "https://script.google.com/macros/s/AKfycbwA_x9aDAi8ed9BKzzy2DU2U4gJHWoOz2flW3GYWttZoZep4_SkTuk_IkJIo9arJp7y/exec";
const LOCKED_SHEET_URL = "https://docs.google.com/spreadsheets/d/1VDOrtq2pui77C8Z8RN_h_HDGLkB752Cok9TFcSVrWOo/edit?usp=sharing";

const App: React.FC = () => {
  const params = new URLSearchParams(window.location.search);
  const sharedWebhook = params.get('w');

  const [view, setView] = useState<AppView | 'monitor'>(() => (localStorage.getItem('isMaster') === 'true' ? 'staff' : 'client'));
  const [isStaffLoggedIn, setIsStaffLoggedIn] = useState(() => localStorage.getItem('isMaster') === 'true');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginModal, setShowLoginModal] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showQrModal, setShowQrModal] = useState(false);
  const [showManualConnect, setShowManualConnect] = useState(false);
  const [manualWebhookInput, setManualWebhookInput] = useState('');
  const [isSyncing, setIsSyncing] = useState(false);
  const [lastSyncTime, setLastSyncTime] = useState<Date>(new Date());
  
  const [webhookUrl, setWebhookUrl] = useState(() => {
    if (sharedWebhook) {
      localStorage.setItem('sheet_webhook', sharedWebhook);
      return sharedWebhook;
    }
    return localStorage.getItem('sheet_webhook') || LOCKED_WEBHOOK_URL;
  });

  // ระบบตรวจจับ URL
  const [publicAppUrl, setPublicAppUrl] = useState(() => {
    const saved = localStorage.getItem('public_app_url');
    if (saved) return saved;
    // พยายามดึงค่าปัจจุบัน แต่ถ้าเป็น localhost จะเตือนผู้ใช้ในภายหลัง
    return window.location.origin + window.location.pathname;
  });

  const isLocalhost = useMemo(() => publicAppUrl.includes('localhost') || publicAppUrl.includes('127.0.0.1'), [publicAppUrl]);

  const [queues, setQueues] = useState<QueueItem[]>([]);
  const [userTicketId, setUserTicketId] = useState<string | null>(() => localStorage.getItem('userTicketId'));
  const [isBookingOpen, setIsBookingOpen] = useState(false);
  const [newBooking, setNewBooking] = useState({ name: '', service: 'ตรวจโรคทั่วไป' as ServiceType });
  const [aiBookingInput, setAiBookingInput] = useState('');
  const [staffFilter, setStaffFilter] = useState<ServiceType | 'ทั้งหมด'>('ทั้งหมด');

  // ลิงก์ที่แชร์จะประกอบด้วย URL เว็บ + Webhook ของฐานข้อมูล
  const shareUrl = useMemo(() => {
    const cleanUrl = publicAppUrl.split('?')[0];
    const connector = cleanUrl.includes('?') ? '&' : '?';
    return `${cleanUrl}${connector}w=${encodeURIComponent(webhookUrl)}`;
  }, [publicAppUrl, webhookUrl]);

  const qrCodeUrl = `https://api.qrserver.com/v1/create-qr-code/?size=512x512&data=${encodeURIComponent(shareUrl)}`;

  const userTicket = useMemo(() => queues.find(q => q.id === userTicketId || q.ticketNumber === localStorage.getItem('userTicketNo')), [queues, userTicketId]);
  const servingList = useMemo(() => queues.filter(q => q.status === 'กำลังตรวจ'), [queues]);
  const waitingList = useMemo(() => queues.filter(q => q.status === 'รอเรียก'), [queues]);
  const completedList = useMemo(() => queues.filter(q => q.status === 'เสร็จสิ้น'), [queues]);
  
  const filteredQueues = useMemo(() => {
    if (staffFilter === 'ทั้งหมด') return queues;
    return queues.filter(q => q.service === staffFilter);
  }, [queues, staffFilter]);

  const syncWithCloud = useCallback(async (isManual = false) => {
    if (isSyncing && !isManual) return;
    setIsSyncing(true);
    try {
      const cloudQueues = await fetchQueuesFromSheet(webhookUrl);
      if (cloudQueues) {
        setQueues(prev => {
          const queueMap = new Map<string, QueueItem>();
          prev.forEach(q => queueMap.set(q.ticketNumber, q));
          cloudQueues.forEach(cq => {
            const existing = queueMap.get(cq.ticketNumber);
            if (!existing || (existing.status === 'รอเรียก')) {
              queueMap.set(cq.ticketNumber, cq);
            } else if (existing && existing.status !== cq.status && !isStaffLoggedIn) {
              queueMap.set(cq.ticketNumber, cq);
            }
          });
          return Array.from(queueMap.values()).sort((a, b) => a.createdAt - b.createdAt);
        });
        setLastSyncTime(new Date());
      }
    } catch (err) {
      console.error("Sync Error", err);
    } finally {
      setIsSyncing(false);
    }
  }, [webhookUrl, isSyncing, isStaffLoggedIn]);

  useEffect(() => {
    if (sharedWebhook) {
      window.history.replaceState({}, document.title, window.location.pathname);
    }
    syncWithCloud(true);
    const interval = setInterval(() => syncWithCloud(), 3000); 
    return () => clearInterval(interval);
  }, [syncWithCloud, sharedWebhook]);

  const updateStatus = async (id: string, status: QueueItem['status'], channel?: string) => {
    setQueues(prev => {
      const newQueues = prev.map(q => q.id === id ? { 
        ...q, 
        status, 
        assignedChannel: channel || q.assignedChannel 
      } : q);
      const updatedItem = newQueues.find(q => q.id === id);
      if (updatedItem) {
        if (status === 'กำลังตรวจ' && isStaffLoggedIn) {
          speakQueue(updatedItem.ticketNumber, updatedItem.assignedChannel || '1');
        }
        setIsSyncing(true);
        saveToGoogleSheet(updatedItem, webhookUrl).then(() => {
          setIsSyncing(false);
          syncWithCloud(true);
        });
      }
      return newQueues;
    });
  };

  const handleAddQueue = async (name: string, service: ServiceType) => {
    const codes: Record<string, string> = {
      'ตรวจโรคทั่วไป': 'GN', 'ทำฟัน': 'DT', 'ตรวจสายตา': 'EC', 'ฉีดวัคซีน': 'VC',
      'ฉุกเฉิน': 'ER', 'เจาะเลือด': 'BL', 'รับยา': 'PH', 'ชำระเงิน': 'PY', 'ปรึกษาเภสัชกร': 'CS'
    };
    const prefix = codes[service] || 'Q';
    const count = queues.filter(q => q.service === service).length + 101;
    const ticketNumber = `${prefix}-${count}`;
    
    const newItem: QueueItem = {
      id: Math.random().toString(36).substr(2, 9),
      ticketNumber,
      name,
      service,
      status: 'รอเรียก',
      estimatedTime: `${queues.filter(q => q.status === 'รอเรียก').length * 5 + 5} นาที`,
      createdAt: Date.now(),
    };

    setQueues(prev => [...prev, newItem]);
    setUserTicketId(newItem.id);
    localStorage.setItem('userTicketId', newItem.id);
    localStorage.setItem('userTicketNo', newItem.ticketNumber);

    setIsSyncing(true);
    await saveToGoogleSheet(newItem, webhookUrl);
    setIsSyncing(false);
    setIsBookingOpen(false);
  };

  const handleLogin = () => {
    if (loginPassword === '1234') {
      setIsStaffLoggedIn(true);
      setView('staff');
      localStorage.setItem('isMaster', 'true');
      setShowLoginModal(false);
    } else {
      alert('รหัสผ่านไม่ถูกต้อง');
    }
  };

  const handleManualConnect = () => {
    if (manualWebhookInput.startsWith('http')) {
      setWebhookUrl(manualWebhookInput);
      localStorage.setItem('sheet_webhook', manualWebhookInput);
      setShowManualConnect(false);
      alert('เชื่อมต่อสำเร็จ!');
      syncWithCloud(true);
    } else {
      alert('กรุณากรอก Webhook URL ที่ถูกต้อง');
    }
  };

  if (view === 'monitor') {
    return (
      <div className="min-h-screen bg-slate-900 text-white p-10 flex flex-col gap-10">
        <div className="flex justify-between items-center border-b border-slate-800 pb-10">
          <div className="flex items-center gap-6">
             <div className="w-20 h-20 bg-blue-600 rounded-3xl flex items-center justify-center text-4xl shadow-2xl shadow-blue-500/20">
                <i className="fas fa-layer-group"></i>
             </div>
             <div>
                <h1 className="text-6xl font-black tracking-tighter">Q-MASTER MONITOR</h1>
                <p className="text-xl text-slate-400 font-bold uppercase tracking-[0.4em]">Live Attendance Stream</p>
             </div>
          </div>
          <button onClick={() => setView('client')} className="text-slate-600 hover:text-white transition"><i className="fas fa-times text-4xl"></i></button>
        </div>

        <div className="grid grid-cols-12 gap-10 flex-1">
          <div className="col-span-8 space-y-10">
            <h2 className="text-4xl font-black flex items-center gap-4 text-emerald-400">
               <span className="w-3 h-3 bg-emerald-500 rounded-full animate-ping"></span>
               กำลังรับบริการ (NOW SERVING)
            </h2>
            <div className="grid grid-cols-2 gap-8">
               {servingList.map(q => (
                 <div key={q.id} className="bg-slate-800 border-2 border-emerald-500/30 rounded-[3rem] p-10 shadow-2xl animate-in zoom-in">
                    <div className="flex justify-between items-start mb-4">
                       <span className="text-2xl font-black text-emerald-400 bg-emerald-400/10 px-6 py-2 rounded-full uppercase">{q.service}</span>
                       <div className="text-right">
                          <p className="text-sm font-black text-slate-500 uppercase">ช่องบริการ</p>
                          <p className="text-7xl font-black text-white">{q.assignedChannel || '1'}</p>
                       </div>
                    </div>
                    <p className="text-9xl font-black tracking-tighter text-white mb-2">{q.ticketNumber}</p>
                    <p className="text-4xl font-bold text-slate-400 truncate">{q.name}</p>
                 </div>
               ))}
               {servingList.length === 0 && <div className="col-span-2 py-32 text-center bg-slate-800/50 rounded-[3rem] border-4 border-dashed border-slate-800 text-slate-600 text-3xl font-black italic">รอเรียกคิวถัดไป...</div>}
            </div>
          </div>

          <div className="col-span-4 bg-slate-800/50 rounded-[4rem] p-10 flex flex-col gap-10 border border-slate-800">
             <div className="text-center space-y-6">
                <h3 className="text-3xl font-black">สแกนเพื่อจองคิว</h3>
                <div className="bg-white p-6 rounded-[3rem] inline-block shadow-2xl">
                   <img src={qrCodeUrl} alt="QR Code" className="w-64 h-64" />
                </div>
                <p className="text-slate-400 font-bold text-lg">สแกนด้วยมือถือเพื่อจองคิว</p>
                {isLocalhost && <p className="text-rose-400 text-xs font-bold bg-rose-400/10 p-2 rounded-lg">ตรวจพบ Localhost: อย่าลืมตั้งค่า Public URL ใน Config</p>}
             </div>
             <div className="flex-1 space-y-4 overflow-hidden">
                <h4 className="text-xl font-black text-blue-400 uppercase tracking-widest">คิวรอถัดไป</h4>
                {waitingList.slice(0, 5).map(q => (
                  <div key={q.id} className="flex justify-between items-center p-6 bg-slate-900/50 rounded-3xl border border-slate-800">
                    <span className="text-4xl font-black">{q.ticketNumber}</span>
                    <span className="text-xl font-bold text-slate-500">{q.service}</span>
                  </div>
                ))}
             </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col font-sans selection:bg-blue-100">
      <nav className="bg-slate-900 text-white border-b border-slate-800 sticky top-0 z-50">
        <div className="max-w-7xl mx-auto px-6 h-20 flex items-center justify-between">
          <div className="flex items-center gap-4">
            <div className={`w-10 h-10 ${isStaffLoggedIn ? 'bg-indigo-600 animate-pulse' : 'bg-blue-600'} rounded-xl flex items-center justify-center shadow-lg`}>
              <i className={`fas ${isStaffLoggedIn ? 'fa-satellite-dish' : 'fa-qrcode'} text-sm`}></i>
            </div>
            <div>
              <span className="text-xl font-black tracking-widest block leading-none">Q-MASTER AI</span>
              <div className="flex items-center gap-2">
                <span className={`text-[9px] font-black ${isStaffLoggedIn ? 'text-indigo-400' : 'text-emerald-400'} uppercase tracking-[0.2em]`}>
                  {isStaffLoggedIn ? 'Master Central' : 'Live Cloud Node'}
                </span>
                <div className={`w-1.5 h-1.5 rounded-full ${isSyncing ? 'bg-blue-400 animate-ping' : 'bg-emerald-500'}`}></div>
              </div>
            </div>
          </div>
          
          <div className="flex items-center gap-3">
            <button onClick={() => setView('client')} className={`px-5 py-2 rounded-xl text-sm font-bold transition-all ${view === 'client' ? 'bg-white text-slate-900 shadow-xl' : 'text-slate-400 hover:text-white'}`}>จองคิว</button>
            <button onClick={() => isStaffLoggedIn ? setView('staff') : setShowLoginModal(true)} className={`px-5 py-2 rounded-xl text-sm font-bold transition-all ${view === 'staff' ? 'bg-indigo-600 text-white shadow-xl' : 'text-slate-400 hover:text-white'}`}>จัดการคิว</button>
            <button onClick={() => setView('monitor')} className="w-10 h-10 flex items-center justify-center rounded-xl bg-slate-800 text-blue-400 hover:bg-blue-600 hover:text-white transition-all">
              <i className="fas fa-tv"></i>
            </button>
          </div>
        </div>
      </nav>

      {/* Localhost Warning Banner */}
      {isStaffLoggedIn && isLocalhost && (
        <div className="bg-rose-600 text-white px-6 py-3 flex items-center justify-center gap-4 animate-in slide-in-from-top duration-500">
           <i className="fas fa-exclamation-triangle animate-bounce"></i>
           <p className="text-xs font-black uppercase tracking-widest">ตรวจพบ Localhost: QR Code อาจเข้าไม่ได้จากมือถือ กรุณาตั้งค่า Public URL ใน Config</p>
           <button onClick={() => setShowSettings(true)} className="bg-white text-rose-600 px-4 py-1 rounded-full text-[10px] font-black uppercase">ตั้งค่าตอนนี้</button>
        </div>
      )}

      <main className="max-w-7xl mx-auto px-6 py-10 flex-1 w-full">
        {!isStaffLoggedIn && (
           <div className="max-w-4xl mx-auto mb-8 bg-emerald-50 border border-emerald-100 p-4 rounded-2xl flex flex-col md:flex-row items-center justify-between gap-4 shadow-sm">
              <div className="flex items-center gap-3 text-emerald-700 font-bold text-sm">
                 <i className="fas fa-link animate-pulse"></i>
                 <span>Cloud Synced: เชื่อมต่อฐานข้อมูลกลางแล้ว</span>
              </div>
              <div className="flex items-center gap-4">
                <button onClick={() => setShowManualConnect(true)} className="text-[10px] text-blue-600 font-black uppercase hover:bg-blue-50 px-3 py-1.5 rounded-lg border border-blue-100 transition">
                   ตั้งค่าเชื่อมต่อใหม่
                </button>
                <div className="text-[10px] text-emerald-400 font-black uppercase tracking-widest">
                   Live: {lastSyncTime.toLocaleTimeString()}
                </div>
              </div>
           </div>
        )}

        {view === 'client' ? (
          <div className="space-y-12">
            {userTicket && (
              <section className="bg-gradient-to-br from-blue-700 to-indigo-900 rounded-[2.5rem] p-10 text-white shadow-2xl relative overflow-hidden animate-in fade-in zoom-in duration-500 border-4 border-white/10">
                <div className="absolute top-0 right-0 p-8 opacity-10"><i className="fas fa-ticket-alt text-[200px] -rotate-12"></i></div>
                <div className="relative z-10 grid grid-cols-1 md:grid-cols-2 gap-10 items-center">
                  <div className="space-y-4">
                    <span className="px-4 py-1.5 bg-white/20 rounded-full text-xs font-black border border-white/30 tracking-tight">บัตรคิวของคุณ</span>
                    <h2 className="text-8xl font-black tracking-tighter drop-shadow-lg">{userTicket.ticketNumber}</h2>
                    <p className="text-3xl font-bold opacity-90">{userTicket.name}</p>
                    <p className="text-lg text-blue-200 font-medium">{userTicket.service}</p>
                  </div>
                  <div className="flex flex-col gap-4">
                    <div className="bg-white/10 backdrop-blur-2xl rounded-3xl p-8 border border-white/20 text-center">
                      <p className="text-[10px] font-black text-blue-200 uppercase tracking-[0.3em] mb-3">สถานะ</p>
                      <p className="text-4xl font-black uppercase tracking-widest">{userTicket.status}</p>
                    </div>
                    {userTicket.assignedChannel && (
                       <div className="bg-amber-500 rounded-3xl p-8 border-4 border-amber-300 text-center shadow-2xl animate-bounce">
                          <p className="text-xl font-black text-white">เชิญที่ช่องบริการ</p>
                          <p className="text-8xl font-black text-white leading-none">{userTicket.assignedChannel}</p>
                       </div>
                    )}
                  </div>
                </div>
              </section>
            )}

            {!userTicket && (
              <div className="grid md:grid-cols-2 gap-10">
                <div className="bg-white border-2 border-dashed border-slate-200 rounded-[3rem] p-16 text-center space-y-8 shadow-sm flex flex-col justify-center">
                  <h2 className="text-4xl font-black text-slate-900 tracking-tight">เริ่มจองคิวใหม่</h2>
                  <p className="text-slate-500 font-medium text-lg leading-relaxed">รับบัตรคิวได้ทันทีผ่านระบบออนไลน์</p>
                  <button onClick={() => setIsBookingOpen(true)} className="bg-blue-600 text-white px-12 py-6 rounded-[2rem] font-black text-2xl hover:bg-blue-700 transition shadow-2xl active:scale-95 mx-auto">
                     <i className="fas fa-plus-circle mr-3"></i> จองคิวตอนนี้
                  </button>
                </div>
                <div className="bg-indigo-900 rounded-[3rem] p-16 text-center text-white space-y-8 shadow-2xl relative overflow-hidden">
                   <div className="relative z-10">
                    <h2 className="text-3xl font-black tracking-tight mb-6">เชื่อมต่อวงคิว</h2>
                    <div className="bg-white p-4 rounded-3xl inline-block shadow-xl">
                      <img src={qrCodeUrl} alt="QR Code" className="w-48 h-48" />
                    </div>
                    <p className="mt-6 text-indigo-300 font-bold">สแกนเพื่อเข้าร่วมระบบคิวเดียวกัน</p>
                    {isLocalhost && <p className="text-[10px] text-rose-300 font-bold mt-2">คำเตือน: QR เป็น localhost มือถืออาจเข้าไม่ได้</p>}
                   </div>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-10">
              <div className="space-y-6">
                <h3 className="text-2xl font-black text-slate-900 flex items-center gap-4">
                  <span className="w-10 h-10 bg-emerald-100 text-emerald-600 rounded-xl flex items-center justify-center"><i className="fas fa-microphone text-sm"></i></span>
                  กำลังเรียก (Active)
                </h3>
                <div className="grid gap-6">{servingList.map(q => <QueueCard key={q.id} item={q} isUserTicket={q.id === userTicketId} />)}</div>
              </div>
              <div className="space-y-6">
                <h3 className="text-2xl font-black text-slate-900 flex items-center gap-4">
                  <span className="w-10 h-10 bg-blue-100 text-blue-600 rounded-xl flex items-center justify-center"><i className="fas fa-users text-sm"></i></span>
                  คิวที่รอ (Waiting)
                </h3>
                <div className="grid gap-6">{waitingList.map(q => <QueueCard key={q.id} item={q} isUserTicket={q.id === userTicketId} />)}</div>
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-8">
            <div className="bg-indigo-900 rounded-[2.5rem] p-8 text-white flex flex-col md:flex-row items-center justify-between gap-8 shadow-2xl">
               <div className="flex items-center gap-6">
                  <div className="w-20 h-20 bg-white/10 rounded-3xl flex items-center justify-center text-4xl"><i className="fas fa-satellite animate-pulse"></i></div>
                  <div>
                    <h2 className="text-3xl font-black tracking-tight">Master Console</h2>
                    <p className="text-indigo-300 font-bold uppercase tracking-widest text-sm">ควบคุมคิวจากอุปกรณ์ทั้งหมด</p>
                  </div>
               </div>
               <div className="flex gap-4">
                  <button onClick={() => setShowQrModal(true)} className="bg-white/10 hover:bg-white/20 text-white px-8 py-4 rounded-2xl font-black flex items-center gap-3 transition border border-white/10">
                     <i className="fas fa-qrcode"></i> Universal QR
                  </button>
                  <button onClick={() => {
                     const next = waitingList[0];
                     if(next) updateStatus(next.id, 'กำลังตรวจ', '1');
                  }} className="bg-emerald-500 text-white px-10 py-4 rounded-2xl font-black text-lg hover:bg-emerald-600 transition shadow-xl active:scale-95">
                     <i className="fas fa-bullhorn mr-2"></i> เรียกคิวถัดไป
                  </button>
               </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-10">
               <div className="lg:col-span-2 space-y-6">
                  <div className="flex justify-between items-center px-4">
                    <h3 className="text-2xl font-black">All Cloud Streams</h3>
                    <div className="flex gap-2">
                       {['ทั้งหมด', 'ตรวจโรคทั่วไป', 'ทำฟัน'].map(f => (
                         <button key={f} onClick={() => setStaffFilter(f as any)} className={`px-4 py-2 rounded-xl text-[10px] font-black transition-all ${staffFilter === f ? 'bg-indigo-600 text-white' : 'bg-white border text-slate-400'}`}>{f.toUpperCase()}</button>
                       ))}
                    </div>
                  </div>
                  <div className="grid gap-6">
                    {filteredQueues.filter(q => q.status !== 'เสร็จสิ้น').map(item => (
                      <QueueCard key={item.id} item={item} onUpdateStatus={updateStatus} showActions />
                    ))}
                  </div>
               </div>
               <div className="space-y-6">
                  <div className="bg-white p-8 rounded-[2.5rem] border border-slate-200 shadow-sm">
                     <h4 className="text-lg font-black mb-6">Activity Log</h4>
                     <div className="space-y-4">
                        {completedList.slice(0, 5).map(q => (
                          <div key={q.id} className="flex items-center justify-between p-4 bg-slate-50 rounded-2xl border">
                             <div><p className="text-sm font-black">{q.ticketNumber}</p><p className="text-[10px] font-bold text-slate-400">{q.name}</p></div>
                             <span className="text-[9px] font-black bg-emerald-100 text-emerald-600 px-3 py-1 rounded-full">DONE</span>
                          </div>
                        ))}
                     </div>
                  </div>
                  <button onClick={() => setShowSettings(true)} className="w-full bg-slate-100 py-4 rounded-2xl text-[11px] font-black text-slate-400 uppercase tracking-widest hover:bg-slate-200 transition">
                     <i className="fas fa-cog mr-2"></i> System Configuration
                  </button>
               </div>
            </div>
          </div>
        )}
      </main>

      {/* Manual Connection Modal */}
      {showManualConnect && (
        <div className="fixed inset-0 bg-slate-900/90 backdrop-blur-md z-[400] flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-xl rounded-[3rem] p-12 space-y-8 animate-in zoom-in">
             <div className="flex justify-between items-center">
               <h3 className="text-3xl font-black">เชื่อมต่อด้วยคีย์คิว</h3>
               <button onClick={() => setShowManualConnect(false)}><i className="fas fa-times text-slate-300"></i></button>
             </div>
             <p className="text-slate-500 font-medium">หากแสกน QR ไม่ติด (Error 404) คุณสามารถนำ **Webhook URL** จากเครื่องแม่มาวางที่นี่เพื่อซิงค์ข้อมูลตรงได้</p>
             <input 
               className="w-full bg-slate-50 border-2 border-slate-100 rounded-2xl px-6 py-4 text-sm font-mono focus:ring-2 focus:ring-blue-500 outline-none"
               placeholder="https://script.google.com/..."
               value={manualWebhookInput}
               onChange={(e) => setManualWebhookInput(e.target.value)}
             />
             <button onClick={handleManualConnect} className="w-full bg-blue-600 text-white py-5 rounded-[2rem] font-black text-xl shadow-xl">เชื่อมต่อข้อมูล</button>
          </div>
        </div>
      )}

      {/* QR Share Modal */}
      {showQrModal && (
        <div className="fixed inset-0 bg-slate-900/90 backdrop-blur-md z-[300] flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-lg rounded-[4rem] p-12 text-center space-y-10 animate-in zoom-in max-h-[95vh] overflow-y-auto">
             <div className="flex flex-col items-center">
                <h3 className="text-4xl font-black tracking-tight mb-2">แสกนเพื่อเชื่อมต่อ</h3>
                <p className="text-slate-400 text-xs font-bold uppercase tracking-widest mb-6">Cloud Sync Enabled</p>
                <div className="bg-white p-8 rounded-[3rem] border-4 border-dashed border-slate-100 shadow-xl mb-6">
                   <img src={qrCodeUrl} alt="QR Code" className="w-full h-auto rounded-2xl" />
                </div>
                <div className="text-left bg-blue-50 p-6 rounded-3xl border border-blue-100 w-full mb-6">
                   <p className="text-[10px] font-black text-blue-600 uppercase tracking-widest mb-2">แก้ปัญหาแสกนไม่ติด (404):</p>
                   <ul className="text-xs font-bold text-blue-800 space-y-2">
                      <li className="flex gap-2"><i className="fas fa-wifi text-blue-400"></i> 1. ตรวจสอบว่ามือถือต่อ Wi-Fi เดียวกัน</li>
                      <li className="flex gap-2"><i className="fas fa-edit text-blue-400"></i> 2. กรอก IP เครื่องแม่ในหน้า Config</li>
                      <li className="flex gap-2"><i className="fas fa-link text-blue-400"></i> 3. ก๊อปปี้ลิงก์ส่งทาง LINE/Messenger</li>
                   </ul>
                </div>
                <div className="flex gap-4 w-full">
                  <button onClick={() => {
                      navigator.clipboard.writeText(shareUrl);
                      alert('คัดลอกลิงก์เรียบร้อย!');
                  }} className="flex-1 bg-blue-100 text-blue-600 py-4 rounded-2xl font-black text-sm">คัดลอกลิงก์แชร์</button>
                  <button onClick={() => setShowQrModal(false)} className="flex-1 bg-slate-900 text-white py-4 rounded-2xl font-black text-sm">ปิด</button>
                </div>
             </div>
          </div>
        </div>
      )}

      {/* Settings Modal */}
      {showSettings && (
        <div className="fixed inset-0 bg-slate-900/90 backdrop-blur-md z-[300] flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-2xl rounded-[4rem] p-12 shadow-2xl space-y-10 animate-in zoom-in max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-center">
              <h3 className="text-3xl font-black">System Master Config</h3>
              <button onClick={() => setShowSettings(false)}><i className="fas fa-times text-slate-300"></i></button>
            </div>
            
            <div className="space-y-6">
              <div className="space-y-3">
                <label className="text-xs font-black uppercase text-slate-400 tracking-widest ml-4">Webhook URL (Cloud Storage)</label>
                <input 
                  className="w-full bg-slate-50 border-2 border-slate-100 rounded-2xl px-6 py-4 text-sm font-mono focus:ring-2 focus:ring-blue-500 outline-none"
                  value={webhookUrl}
                  onChange={(e) => setWebhookUrl(e.target.value)}
                />
              </div>

              <div className="space-y-3">
                <label className="text-xs font-black uppercase text-slate-400 tracking-widest ml-4">Public App URL (สำคัญสำหรับ QR)</label>
                <div className="flex gap-2">
                  <input 
                    className="flex-1 bg-slate-50 border-2 border-slate-100 rounded-2xl px-6 py-4 text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                    placeholder="เช่น http://192.168.1.10:5173"
                    value={publicAppUrl}
                    onChange={(e) => setPublicAppUrl(e.target.value)}
                  />
                  <button onClick={() => setPublicAppUrl(window.location.origin + window.location.pathname)} className="bg-slate-100 px-4 rounded-xl text-[10px] font-black uppercase">รีเซ็ต</button>
                </div>
                <div className="p-4 bg-amber-50 rounded-2xl border border-amber-100">
                   <p className="text-[10px] font-bold text-amber-800 leading-relaxed">
                      💡 <strong>วิธีแก้ Error 404:</strong> หากคุณรันบนคอมที่บ้าน ให้กรอก IP ของเครื่องคอมพิวเตอร์แทนคำว่า localhost (เช่น http://192.168.1.5:5173) เพื่อให้มือถือที่ใช้ Wi-Fi เดียวกันแสกนเข้าได้จริง
                   </p>
                </div>
              </div>
            </div>

            <button onClick={() => {
              localStorage.setItem('sheet_webhook', webhookUrl);
              localStorage.setItem('public_app_url', publicAppUrl);
              setShowSettings(false);
              syncWithCloud(true);
              alert('บันทึกการตั้งค่าแล้ว QR Code ของคุณพร้อมใช้งาน!');
            }} className="w-full bg-slate-900 text-white py-8 rounded-[2.5rem] font-black text-2xl shadow-2xl">บันทึกและอัปเดตระบบ</button>
          </div>
        </div>
      )}

      {/* Login Modal (เดิม) */}
      {showLoginModal && (
        <div className="fixed inset-0 bg-slate-900/95 backdrop-blur-md z-[200] flex items-center justify-center p-4">
          <div className="bg-white w-full max-sm rounded-[3rem] p-12 shadow-2xl space-y-10 animate-in slide-in-from-bottom-12">
            <h3 className="text-3xl font-black text-center tracking-tight">Master Auth</h3>
            <input type="password" className="w-full bg-slate-50 border-4 border-slate-50 rounded-3xl px-6 py-5 text-center text-4xl font-black outline-none focus:border-indigo-400" value={loginPassword} onChange={e => setLoginPassword(e.target.value)} onKeyDown={e => e.key === 'Enter' && handleLogin()} autoFocus />
            <button onClick={handleLogin} className="w-full bg-indigo-600 text-white py-5 rounded-[2rem] font-black text-xl">เข้าสู่ระบบแม่ข่าย</button>
            <button onClick={() => setShowLoginModal(false)} className="w-full text-slate-400 text-xs font-bold mt-4 uppercase tracking-widest">ยกเลิก</button>
          </div>
        </div>
      )}

      {/* Booking Modal (เดิม) */}
      {isBookingOpen && (
        <div className="fixed inset-0 bg-slate-900/90 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-4xl rounded-[3rem] shadow-2xl overflow-hidden flex flex-col h-[90vh] animate-in zoom-in-95">
            <div className="p-12 border-b flex justify-between items-center bg-slate-50">
              <h3 className="text-4xl font-black tracking-tighter uppercase">จองคิวออนไลน์</h3>
              <button onClick={() => setIsBookingOpen(false)} className="w-14 h-14 border-2 rounded-full flex items-center justify-center hover:bg-white transition"><i className="fas fa-times text-lg"></i></button>
            </div>
            <div className="p-12 space-y-10 flex-1 overflow-y-auto">
              <div className="bg-blue-600 p-10 rounded-[2.5rem] text-white shadow-xl relative overflow-hidden">
                   <div className="absolute top-0 right-0 p-8 opacity-10"><i className="fas fa-robot text-9xl"></i></div>
                   <div className="relative z-10">
                     <p className="text-[11px] font-black uppercase tracking-[0.3em] mb-4">AI Smart Assistant</p>
                     <div className="flex gap-4">
                        <input className="flex-1 bg-white/10 border-2 border-white/20 rounded-[1.5rem] px-6 py-5 text-xl font-bold outline-none placeholder:text-blue-200" placeholder="พิมพ์ชื่อและบริการ..." value={aiBookingInput} onChange={e => setAiBookingInput(e.target.value)} />
                        <button onClick={async () => {
                          const result = await parseBookingRequest(aiBookingInput);
                          if(result) setNewBooking({ name: result.name || '', service: (SERVICES.find(s => s === result.service) || 'ตรวจโรคทั่วไป') as ServiceType });
                        }} className="bg-white text-blue-600 px-12 rounded-[1.5rem] font-black text-lg">Analyze</button>
                     </div>
                   </div>
              </div>
              <div className="grid md:grid-cols-2 gap-10">
                <div className="space-y-4">
                  <label className="text-xs font-black uppercase text-slate-400 ml-4 tracking-widest">ชื่อผู้จอง</label>
                  <input className="w-full bg-slate-50 border-4 border-slate-50 rounded-[2rem] px-8 py-6 text-3xl font-black outline-none focus:border-blue-400" placeholder="ระบุชื่อ..." value={newBooking.name} onChange={e => setNewBooking({...newBooking, name: e.target.value})} />
                </div>
                <div className="space-y-4">
                  <label className="text-xs font-black uppercase text-slate-400 ml-4 tracking-widest">เลือกแผนก</label>
                  <div className="grid grid-cols-2 gap-3">
                    {SERVICES.map(srv => (
                      <button key={srv} onClick={() => setNewBooking({...newBooking, service: srv})} className={`py-4 rounded-2xl border-2 font-black text-[11px] ${newBooking.service === srv ? 'border-blue-600 bg-blue-50 text-blue-600' : 'border-slate-100 text-slate-400'}`}>{srv}</button>
                    ))}
                  </div>
                </div>
              </div>
              <button onClick={() => handleAddQueue(newBooking.name, newBooking.service)} disabled={!newBooking.name} className="w-full bg-slate-900 text-white py-8 rounded-[2.5rem] font-black text-4xl shadow-2xl disabled:opacity-30">รับบัตรคิวออนไลน์</button>
            </div>
          </div>
        </div>
      )}

      <AIChatAssistant queues={queues} isAdminMode={view === 'staff' && isStaffLoggedIn} onUpdateStatus={updateStatus} />
      
      <footer className="bg-white border-t border-slate-200 py-12 text-center">
        <p className="text-slate-300 text-[9px] font-black uppercase tracking-[0.4em]">Universal Q-Master AI &bull; Smart Network Active</p>
      </footer>
    </div>
  );
};

export default App;
