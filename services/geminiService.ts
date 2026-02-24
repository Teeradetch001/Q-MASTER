
import { GoogleGenAI, Type, FunctionDeclaration, Modality } from "@google/genai";
import { QueueItem, ServiceType } from "../types";

const getAI = () => new GoogleGenAI({ apiKey: process.env.API_KEY });

// ฟังก์ชันช่วยในการถอดรหัสเสียง (ตาม GUIDELINE)
function decodeBase64(base64: string) {
  const binaryString = atob(base64);
  const bytes = new Uint8Array(binaryString.length);
  for (let i = 0; i < binaryString.length; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes;
}

async function decodeAudioData(data: Uint8Array, ctx: AudioContext, sampleRate: number, numChannels: number): Promise<AudioBuffer> {
  const dataInt16 = new Int16Array(data.buffer);
  const frameCount = dataInt16.length / numChannels;
  const buffer = ctx.createBuffer(numChannels, frameCount, sampleRate);
  for (let channel = 0; channel < numChannels; channel++) {
    const channelData = buffer.getChannelData(channel);
    for (let i = 0; i < frameCount; i++) {
      channelData[i] = dataInt16[i * numChannels + channel] / 32768.0;
    }
  }
  return buffer;
}

export const speakQueue = async (ticket: string, channel: string) => {
  try {
    const ai = getAI();
    const prompt = `Say clearly in Thai: "เชิญหมายเลข ${ticket.split('').join(' ')} ที่ช่องบริการ ${channel} ค่ะ"`;
    
    const response = await ai.models.generateContent({
      model: "gemini-2.5-flash-preview-tts",
      contents: [{ parts: [{ text: prompt }] }],
      config: {
        responseModalities: [Modality.AUDIO],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: 'Kore' }, // หรือเลือก Puck, Charon, Kore, Fenrir
          },
        },
      },
    });

    const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
    if (base64Audio) {
      const audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: 24000 });
      const audioBuffer = await decodeAudioData(decodeBase64(base64Audio), audioCtx, 24000, 1);
      const source = audioCtx.createBufferSource();
      source.buffer = audioBuffer;
      source.connect(audioCtx.destination);
      source.start();
    }
  } catch (error) {
    console.error("TTS Error:", error);
  }
};

export const controlQueueFunctionDeclaration: FunctionDeclaration = {
  name: 'updateQueueStatus',
  parameters: {
    type: Type.OBJECT,
    description: 'อัปเดตสถานะของคิว เช่น เรียกคิว, เปลี่ยนช่องบริการ หรือจบการทำงาน',
    properties: {
      ticketNumber: {
        type: Type.STRING,
        description: 'หมายเลขบัตรคิว เช่น GN-101, DT-102',
      },
      status: {
        type: Type.STRING,
        description: 'สถานะใหม่: "กำลังตรวจ", "เสร็จสิ้น", "รอเรียก", "ยกเลิก"',
      },
      channel: {
        type: Type.STRING,
        description: 'หมายเลขช่องบริการ (ถ้ามี) เช่น 1, 2, 3, A, B',
      },
    },
    required: ['ticketNumber', 'status'],
  },
};

export const getProAssistantResponse = async (userMessage: string, context: string, isAdmin: boolean = false) => {
  try {
    const ai = getAI();
    const config: any = {
      thinkingConfig: { thinkingBudget: 32768 },
      systemInstruction: `คุณคือ "Q-Master Assistant" ระบบเว็บแม่ควบคุมคิวอัจฉริยะ 
      บริบท: ${context}.
      หากได้รับคำสั่ง "เรียก" หรือ "call" ให้ใช้ tool updateQueueStatus โดยเปลี่ยนสถานะเป็น "กำลังตรวจ" 
      หากผู้ใช้ไม่ระบุช่องบริการ ให้สุ่มหรือเลือกช่อง 1-3 ให้โดยอัตโนมัติ`,
    };

    if (isAdmin) {
      config.tools = [{ functionDeclarations: [controlQueueFunctionDeclaration] }];
    }

    const response = await ai.models.generateContent({
      model: 'gemini-3-pro-preview',
      contents: userMessage,
      config: config,
    });

    return {
      text: response.text,
      functionCalls: response.functionCalls,
    };
  } catch (error) {
    console.error("Gemini Error:", error);
    return { text: "เกิดข้อผิดพลาดในการเชื่อมต่อ AI" };
  }
};

export const getQuickSummary = async (queues: QueueItem[]) => {
  try {
    const ai = getAI();
    const summaryPrompt = `สรุปสถานะสั้นๆ 1 ประโยค: ${JSON.stringify(queues)}`;
    const response = await ai.models.generateContent({
      model: 'gemini-flash-lite-latest',
      contents: summaryPrompt,
    });
    return response.text || "ระบบปกติ";
  } catch (error) {
    return "กำลังปรับปรุงข้อมูล...";
  }
};

export const parseBookingRequest = async (input: string) => {
  try {
    const ai = getAI();
    const response = await ai.models.generateContent({
      model: 'gemini-3-flash-preview',
      contents: `Extract name and service from: "${input}"`,
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            name: { type: Type.STRING },
            service: { type: Type.STRING },
          },
          required: ["name", "service"]
        }
      }
    });
    return JSON.parse(response.text?.trim() || '{}');
  } catch (error) {
    return null;
  }
};

export const saveToGoogleSheet = async (item: QueueItem, webhookUrl: string) => {
  if (!webhookUrl || !webhookUrl.startsWith('http')) return false;
  try {
    await fetch(webhookUrl, {
      method: 'POST',
      mode: 'no-cors',
      headers: { 'Content-Type': 'text/plain' },
      body: JSON.stringify({
        action: 'save',
        date: new Date().toLocaleDateString('th-TH'),
        time: new Date().toLocaleTimeString('th-TH'),
        ticket: item.ticketNumber,
        name: item.name,
        service: item.service,
        status: item.status,
        channel: item.assignedChannel || '-'
      }),
    });
    return true;
  } catch (error) {
    return false;
  }
};

export const fetchQueuesFromSheet = async (webhookUrl: string): Promise<QueueItem[] | null> => {
  if (!webhookUrl || !webhookUrl.startsWith('http')) return null;
  try {
    const response = await fetch(`${webhookUrl}?action=fetch`);
    if (!response.ok) return null;
    const data = await response.json();
    if (Array.isArray(data)) {
      return data.map((row: any) => ({
        id: (row.ticket || 'Q') + (row.time || Date.now()),
        ticketNumber: row.ticket || 'Unknown',
        name: row.name || 'No Name',
        service: (row.service || 'ตรวจโรคทั่วไป') as ServiceType,
        status: (row.status || 'รอเรียก') as QueueItem['status'],
        assignedChannel: row.channel === '-' ? undefined : row.channel,
        estimatedTime: 'รอเรียก',
        createdAt: Date.now()
      }));
    }
    return null;
  } catch (error) {
    return null;
  }
};
