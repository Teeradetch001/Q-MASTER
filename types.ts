
export type ServiceType = 
  | 'ตรวจโรคทั่วไป' 
  | 'ทำฟัน' 
  | 'ตรวจสายตา' 
  | 'ฉีดวัคซีน' 
  | 'ฉุกเฉิน' 
  | 'เจาะเลือด' 
  | 'รับยา' 
  | 'ชำระเงิน' 
  | 'ปรึกษาเภสัชกร';

export interface QueueItem {
  id: string;
  ticketNumber: string;
  name: string;
  service: ServiceType;
  status: 'รอเรียก' | 'กำลังตรวจ' | 'เสร็จสิ้น' | 'ยกเลิก';
  assignedChannel?: string; // เพิ่มช่องบริการที่ได้รับมอบหมาย
  estimatedTime: string;
  createdAt: number;
}

export interface ChatMessage {
  role: 'user' | 'model';
  content: string;
  isThinking?: boolean;
}

export type AppView = 'client' | 'staff';
