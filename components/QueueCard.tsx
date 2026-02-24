
import React, { useState } from 'react';
import { QueueItem } from '../types';

interface QueueCardProps {
  item: QueueItem;
  onUpdateStatus?: (id: string, status: QueueItem['status'], channel?: string) => void;
  showActions?: boolean;
  isUserTicket?: boolean;
}

const QueueCard: React.FC<QueueCardProps> = ({ item, onUpdateStatus, showActions = false, isUserTicket = false }) => {
  const [showChannelSelect, setShowChannelSelect] = useState(false);
  const channels = ['1', '2', '3', '4', '5', 'A', 'B', 'C'];

  const getStatusConfig = (status: string) => {
    switch (status) {
      case 'รอเรียก': return { color: 'bg-blue-600', text: 'รอรับบริการ' };
      case 'กำลังตรวจ': return { color: 'bg-emerald-600', text: 'กำลังดำเนินการ' };
      case 'เสร็จสิ้น': return { color: 'bg-slate-400', text: 'เสร็จสิ้น' };
      default: return { color: 'bg-slate-500', text: status };
    }
  };

  const config = getStatusConfig(item.status);

  return (
    <div className={`bg-white border ${isUserTicket ? 'border-blue-500 ring-4 ring-blue-100' : 'border-slate-200'} rounded-[1.5rem] overflow-hidden shadow-sm hover:shadow-xl transition-all duration-300 relative group`}>
      <div className={`${isUserTicket ? 'bg-blue-700' : config.color} px-5 py-3 text-white flex justify-between items-center`}>
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-black uppercase tracking-widest">{config.text}</span>
          {isUserTicket && <span className="bg-white text-blue-700 text-[9px] px-2 py-0.5 rounded-full font-black animate-pulse">คิวของคุณ</span>}
        </div>
        <span className="text-[10px] font-bold opacity-80 bg-black/20 px-3 py-1 rounded-full">{item.service}</span>
      </div>
      
      <div className="p-6">
        <div className="flex justify-between items-start">
          <div className="flex-1">
            <p className={`text-6xl font-black ${isUserTicket ? 'text-blue-900' : 'text-slate-900'} tracking-tighter mb-1`}>{item.ticketNumber}</p>
            <p className="text-lg font-bold text-slate-700 truncate">{item.name}</p>
          </div>
          
          {item.assignedChannel && (
            <div className="bg-amber-500 text-white px-4 py-2 rounded-2xl text-center shadow-lg shadow-amber-200 animate-in zoom-in duration-300">
               <p className="text-[10px] font-black uppercase tracking-tighter opacity-80">ช่องบริการ</p>
               <p className="text-2xl font-black leading-none">{item.assignedChannel}</p>
            </div>
          )}
        </div>

        <div className="mt-4 flex items-center justify-between text-[11px]">
          <div className="flex items-center gap-1.5 text-slate-400 font-bold uppercase">
             <i className="fas fa-clock"></i>
             <span>เวลารอ: {item.status === 'กำลังตรวจ' ? 'เข้าตรวจแล้ว' : item.estimatedTime}</span>
          </div>
          <div className="text-slate-300 font-medium">#{item.id.slice(0, 4)}</div>
        </div>

        {showActions && onUpdateStatus && item.status !== 'เสร็จสิ้น' && (
          <div className="mt-5 pt-5 border-t border-slate-50">
            {item.status === 'รอเรียก' && !showChannelSelect && (
              <button 
                onClick={() => setShowChannelSelect(true)}
                className="w-full py-3.5 bg-blue-700 text-white rounded-2xl font-black hover:bg-blue-800 transition-all shadow-lg active:scale-95 flex items-center justify-center gap-2"
              >
                <i className="fas fa-bullhorn"></i>
                เรียกไปที่ช่องบริการ...
              </button>
            )}

            {showChannelSelect && (
               <div className="space-y-3 animate-in fade-in slide-in-from-top-2 duration-300">
                  <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest text-center">เลือกช่องบริการ</p>
                  <div className="grid grid-cols-4 gap-2">
                    {channels.map(c => (
                      <button 
                        key={c} 
                        onClick={() => {
                          onUpdateStatus(item.id, 'กำลังตรวจ', c);
                          setShowChannelSelect(false);
                        }}
                        className="py-2 bg-slate-100 hover:bg-blue-600 hover:text-white rounded-xl font-black transition-colors"
                      >
                        {c}
                      </button>
                    ))}
                  </div>
                  <button 
                    onClick={() => setShowChannelSelect(false)}
                    className="w-full text-[10px] font-bold text-slate-400 uppercase hover:text-slate-600"
                  >
                    ยกเลิก
                  </button>
               </div>
            )}

            {item.status === 'กำลังตรวจ' && (
              <button 
                onClick={() => onUpdateStatus(item.id, 'เสร็จสิ้น')}
                className="w-full py-3.5 bg-emerald-600 text-white rounded-2xl font-black hover:bg-emerald-700 transition-all shadow-lg active:scale-95 flex items-center justify-center gap-2"
              >
                <i className="fas fa-check-double"></i>
                เสร็จสิ้นขั้นตอนบริการ
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default QueueCard;
