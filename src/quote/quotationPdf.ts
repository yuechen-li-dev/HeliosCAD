import { PDFDocument, PageSizes, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import regularUrl from '@expo-google-fonts/inter/400Regular/Inter_400Regular.ttf?url';
import boldUrl from '@expo-google-fonts/inter/700Bold/Inter_700Bold.ttf?url';
import { issue, type Offer } from './quotation';

const ink=rgb(.06,.15,.21), muted=rgb(.29,.37,.42), white=rgb(1,1,1), teal=rgb(.02,.41,.4);
const light=rgb(.91,.96,.95), hair=rgb(.8,.85,.85);
async function load(url:string) {
  const data=await fetch(url);
  if(!data.ok) throw Error('Could not load the quotation font.');
  return data.arrayBuffer();
}

export async function quotationPdf(o:Offer, draft=false) {
  if(!draft && issue(o)) throw Error(issue(o));
  const pdf=await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  // Subsetting Inter drops glyph outlines in both Chrome and Poppler. Embed the complete TTFs.
  const [regular,bold]=await Promise.all([regularUrl,boldUrl].map(async url=>pdf.embedFont(await load(url),{subset:false}))) as [PDFFont,PDFFont];
  const supported=new Set(regular.getCharacterSet());
  const title=o.firm && !o.prices.range ? 'Quotation' : 'Budgetary estimate';
  pdf.setTitle(title+' '+o.number);
  pdf.setAuthor(o.shop.shop);
  const [w,h]=o.shop.paper==='A4'?PageSizes.A4:PageSizes.Letter;
  const x=40, right=w-x, width=right-x, end=h-74;
  let p:PDFPage, y=0;
  const rect=(l:number,t:number,a:number,b:number,color=hair)=>p.drawRectangle({x:l,y:h-t-b,width:a,height:b,color});
  function text(s:string,l:number,t:number,size=10,font=regular,color=ink,alignRight=false) {
    for(const char of s) if(!supported.has(char.codePointAt(0)!)) throw Error('Unsupported PDF character “'+char+'”. Replace it to export.');
    if(s) p.drawText(s,{x:alignRight?l-font.widthOfTextAtSize(s,size):l,y:h-t,size,font,color});
  }
  function wrap(value:string,max:number,size=10,font=regular) {
    const lines:string[]=[];
    for(const para of value.trim().split(/\r?\n/)) {
      let line='';
      for(const word of para.split(/\s+/)) {
        const next=line?line+' '+word:word;
        if(font.widthOfTextAtSize(next,size)<=max) {line=next;continue;}
        if(line) lines.push(line);
        line='';
        for(const ch of word) {
          if(font.widthOfTextAtSize(line+ch,size)>max) {lines.push(line);line='';}
          line+=ch;
        }
      }
      lines.push(line);
    }
    return lines;
  }
  function block(lines:string[],l:number,t:number,step=14,size=10,font=regular,color=ink,align=false) {
    lines.forEach((s,i)=>text(s,l,t+i*step,size,font,color,align));
    return t+step*lines.length;
  }
  const number=(o.number||'Unnumbered')+'   /   Rev '+o.revision;
  const shop=o.shop.shop||'Shop name';
  const check=(s:string,len:number,size:number,font:PDFFont,label:string)=>{
    if(font.widthOfTextAtSize(s,size)>len) throw Error('Shorten the '+label+' to fit the page header.');
  };
  check(number,215,10,bold,'quotation number or revision');
  check(shop,width-265,15,bold,'shop name');
  function page(first=false) {
    p=pdf.addPage([w,h]);
    rect(x,32,26,26,teal);
    for(let i=0;i<3;i++) rect(x+5+i*6,38+i*3,4,14-i*3,white);
    text(shop,x+36,51,15,bold);
    text(title,right,51,20,bold,ink,true);
    text(number,right,71,10,bold,teal,true);
    if(draft) text('DRAFT',right,24,9,bold,teal,true);
    y=85;
    if(first) {
      const contact=[o.shop.address,o.shop.contact].filter(Boolean).join('\n');
      y=Math.max(y,block(wrap(contact,width-235,9),x+36,69,13,9,regular,muted)+9);
      rect(x,y,width,1);
      y+=23;
      text('PREPARED FOR',x,y,8,bold,teal);
      const nameEnd=block(wrap(o.customer||'Customer',width-236,13,bold),x,y+21,17,13,bold);
      const customerEnd=block(wrap(o.attention,width-236,9),x,nameEnd,13,9,regular,muted);
      const label=right-201;
      text('Issued',label,y,9,regular,muted);
      text(o.issued,right,y,10,bold,ink,true);
      text('Valid through',label,y+19,9,regular,muted);
      text(o.expires,right,y+19,10,bold,ink,true);
      if(o.reference) text('RFQ',label,y+38,9,regular,muted);
      y=Math.max(customerEnd,block(wrap(o.reference,155,9,bold),right,y+38,13,9,bold,ink,true))+20;
      if(y>end-125) throw Error('Shorten the address, customer or RFQ details.');
    } else {rect(x,y,width,1);y+=16;}
  }
  function table() {
    rect(x,y,width,26,ink);
    text('PART / DESCRIPTION',x+10,y+17,8,bold,white);
    text('MATERIAL',x+width*.34,y+17,8,bold,white);
    for(const [s,pos] of [['QTY',.562],['UNIT  /  USD',.76],['AMOUNT  /  USD',1]] as const)
      text(s,x+width*pos-10,y+17,8,bold,white,true);
    y+=26;
  }
  page(true);
  table();
  const hasBreaks=o.prices.lines.some(l=>l.alternatives?.length);
  for(const [i,part] of o.prices.lines.entries()) {
    const lots=[part,...(part.alternatives??[])].sort((a,b)=>a.qty-b.qty);
    for(const option of lots) {
      const line={...part,...option};
      const name=wrap((hasBreaks?String(i+1)+'.  ':'')+line.description,width*.34-20,10,bold);
      const mat=wrap(line.material,width*.17-8,9);
      const qty=String(line.qty);
      check(qty,34,10,regular,'line quantity');
      const unit=wrap(line.unit,width*.198-10,9);
      const lot=wrap(line.amount,width*.24-10,9,bold);
      const height=Math.max(name.length,mat.length,unit.length,lot.length)*14+24;
      if(height>end-127) throw Error('Shorten a part description or material.');
      if(y+height>end) {page(); table();}
      block(name,x+10,y+22,14,10,bold);
      block(mat,x+width*.34,y+22,14,9);
      text(qty,x+width*.562-10,y+22,10,regular,ink,true);
      block(unit,x+width*.76-10,y+22,14,9,regular,ink,true);
      block(lot,right-10,y+22,14,9,bold,ink,true);
      y+=height;
      rect(x,y,width,.65);
    }
  }
  if(y+98>end) page();
  const total=o.prices.total;
  const size=Math.min(19,19*(width-177)/bold.widthOfTextAtSize(total,19));
  if(size<9) throw Error('Total is too long to display.');
  rect(x,y,width,46,light);
  text(hasBreaks?'ALTERNATIVE LOTS  /  USD':o.prices.range?'ESTIMATED RANGE  /  USD':'TOTAL  /  USD',x+10,y+28,9,bold,teal);
  text(total,right-10,y+30,size,bold,ink,true);
  y+=63;
  text('Prices exclude taxes and freight.',right,y,9,regular,muted,true);
  if(title!=='Quotation') {y+=17;text('For planning only. Confirm pricing with the shop before placing an order.',x,y,10,bold,teal);}
  y+=36;
  function section(label:string,value:string,full=false) {
    const lines=wrap(value||'—',full?width:width-115);
    const height=(full?30:14)+lines.length*15;
    if(height>end-101) throw Error('Shorten the '+label.toLowerCase()+' section to fit one page.');
    if(y+height>end) page();
    text(label,x,y+12,full?11:10,bold,full?teal:ink);
    block(lines,full?x:x+115,y+(full?32:12),15);
    y+=height;
    rect(x,y,width,.65);
    y+=8;
  }
  section('Scope of supply',o.scope,true);
  section('Lead time',o.shop.lead);
  section('Payment',o.shop.payment);
  section('Delivery',o.shop.delivery);
  if(title==='Quotation') section('How to order',o.shop.ordering);
  pdf.getPages().forEach((sheet,i)=>{
    p=sheet;
    rect(x,h-49,width,1,teal);
    text(number,x,h-30,9,bold);
    text((draft?'DRAFT   /   ':'')+title+'     •     '+(i+1)+' / '+pdf.getPageCount(),right,h-30,9,regular,muted,true);
  });
  return pdf.save();
}
