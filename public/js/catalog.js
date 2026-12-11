/*
  PLUS product catalog — edit this file to change garments, prices, colors and options.
  Prices are display-only ("starting at"); the real price is set per quote in the admin page.
*/
const products = [
  { id:'tshirt',     name:'T-Shirt',    cat:'tops',       icon:'👕', price:'$28', desc:'A clean, structured tee built for custom graphics. Works with screen print, DTG, or embroidery.', tags:['Screen print','Embroidery','DTG','All-over'], fabrics:['100% Cotton','Tri-blend','Heavyweight 280g','Bamboo blend'], hasLining:false, hasZipper:false },
  { id:'hoodie',     name:'Hoodie',     cat:'outerwear',  icon:'🧥', price:'$55', desc:'Midweight pullover hoodie with double-lined hood and kangaroo pocket.', tags:['Embroidery','Screen print','Puff print'], fabrics:['French Terry','Heavyweight Fleece 400g','Cotton Blend','Recycled Poly'], hasLining:false, hasZipper:false },
  { id:'pants',      name:'Pants',      cat:'bottoms',    icon:'👖', price:'$65', desc:'Relaxed-fit trousers with side seam and cargo pocket placement.', tags:['Embroidery','Woven label','Heat transfer'], fabrics:['Twill Cotton','Linen Blend','Nylon Ripstop','Fleece'], hasLining:false, hasZipper:true },
  { id:'jacket',     name:'Jacket',     cat:'outerwear',  icon:'🥼', price:'$85', desc:'Structured coach jacket or bomber. Wide canvas for back graphics, chest embroidery, and custom lining.', tags:['Embroidery','Screen print','Sublimation'], fabrics:['Nylon Shell','Cotton Twill','Satin','Fleece lined'], hasLining:true, hasZipper:true },
  { id:'sweatpants', name:'Sweatpants', cat:'bottoms',    icon:'👖', price:'$58', desc:'Heavyweight sweatpants with ribbed cuffs and waistband.', tags:['Embroidery','Screen print','Heat transfer'], fabrics:['Heavyweight Fleece','French Terry','Cotton Blend','Recycled Poly'], hasLining:false, hasZipper:false },
  { id:'socks',      name:'Socks',      cat:'accessories',icon:'🧦', price:'$14', desc:'Mid-length custom knit socks. Full custom pattern or logo knit directly into the fabric.', tags:['Custom knit','Jacquard weave'], fabrics:['Cotton-nylon blend','Merino wool','Athletic poly'], hasLining:false, hasZipper:false },
  { id:'hat',        name:'Hat / Cap',  cat:'accessories',icon:'🧢', price:'$22', desc:'Six-panel structured or unstructured cap with front panel embroidery and underbrim print options.', tags:['Embroidery','Woven label','Underbrim print'], fabrics:['Cotton twill','Wool blend','Mesh back','Corduroy'], hasLining:true, hasZipper:false },
  { id:'jersey',     name:'Jersey',     cat:'tops',       icon:'👕', price:'$48', desc:'Athletic or fashion jersey with full sublimation or screen print capability.', tags:['Sublimation','Screen print','Embroidery'], fabrics:['Performance mesh','Dry-fit poly','Cotton slub','Heavy jersey'], hasLining:false, hasZipper:false },
  { id:'bag',        name:'Bag',        cat:'accessories',icon:'👜', price:'$38', desc:'Tote, drawstring, or backpack silhouette with custom exterior print and interior lining.', tags:['Screen print','Embroidery','Woven tag'], fabrics:['Canvas 12oz','Nylon','Recycled PET','Cotton canvas'], hasLining:true, hasZipper:true },
  { id:'shorts',     name:'Shorts',     cat:'bottoms',    icon:'🩳', price:'$42', desc:'Mid-thigh or long shorts in athletic or casual cut.', tags:['Screen print','Embroidery','Sublimation'], fabrics:['Mesh poly','Cotton Twill','Nylon','French Terry'], hasLining:false, hasZipper:false },
  { id:'dress',      name:'Dress',      cat:'formalwear', icon:'👗', price:'$120', desc:'Floor-length or midi custom dress. Structured bodice, custom silhouette, and hand-selected fabric.', tags:['Cut & Sew','Custom lining','Embroidery'], fabrics:['Silk Charmeuse','Duchess Satin','Crepe','Linen'], hasLining:true, hasZipper:true },
  { id:'blazer',     name:'Blazer',     cat:'formalwear', icon:'🧥', price:'$95',  desc:'Tailored single or double-breasted blazer. Structured shoulder, custom lining, and bespoke button placement.', tags:['Cut & Sew','Embroidery','Custom lining'], fabrics:['Wool Blend','Linen','Velvet','Cotton Twill'], hasLining:true, hasZipper:false },
  { id:'skirt',      name:'Skirt',      cat:'formalwear', icon:'👗', price:'$68',  desc:'Midi or maxi skirt in your choice of silhouette — A-line, column, or draped. Custom waistband and lining.', tags:['Cut & Sew','Custom lining','Woven label'], fabrics:['Satin','Wool Blend','Linen','Denim 12oz'], hasLining:true, hasZipper:true },
];

const colors = [
  {name:'White',hex:'#FAFAF8',border:'#ccc'},{name:'Black',hex:'#111110'},{name:'Rust',hex:'#D85A30'},
  {name:'Cobalt',hex:'#2563EB'},{name:'Forest',hex:'#1D6A4A'},{name:'Amber',hex:'#D97706'},
  {name:'Lavender',hex:'#7C6FF7'},{name:'Rose',hex:'#E05C8A'},{name:'Slate',hex:'#6B7280'},
  {name:'Sage',hex:'#84A87A'},{name:'Cream',hex:'#F5F0E8',border:'#ccc'},{name:'Navy',hex:'#1E3A5F'},
];

const accentColors = [
  {name:'Black',hex:'#111110'},{name:'White',hex:'#FAFAF8',border:'#ccc'},{name:'Silver',hex:'#A8A8A8'},
  {name:'Gold',hex:'#D4A017'},{name:'Rust',hex:'#D85A30'},{name:'Navy',hex:'#1E3A5F'},
  {name:'Forest',hex:'#1D6A4A'},{name:'Rose',hex:'#E05C8A'},
];

const threadColors = [
  {name:'White',hex:'#FAFAF8',border:'#ccc'},{name:'Black',hex:'#111110'},{name:'Red',hex:'#E24B4A'},
  {name:'Gold',hex:'#D4A017'},{name:'Navy',hex:'#1E3A5F'},{name:'Royal blue',hex:'#2563EB'},
  {name:'Forest',hex:'#1D6A4A'},{name:'Rust',hex:'#D85A30'},{name:'Pink',hex:'#E05C8A'},
  {name:'Silver',hex:'#A8A8A8'},{name:'Cream',hex:'#F5F0E8',border:'#ccc'},{name:'Purple',hex:'#7C6FF7'},
];

const placements  = ['Front center','Back center','Left chest','Right chest','Sleeve','All over'];
const printMethods = [
  {name:'Screen print',sub:'Bold graphics'},
  {name:'Embroidery',sub:'Raised texture'},
  {name:'DTG',sub:'Photo quality'},
  {name:'Sublimation',sub:'All-over seamless'},
  {name:'Puff print',sub:'3D raised'},
  {name:'Heat transfer',sub:'Versatile, fast'},
];
const textPlacements = ['Front','Back','Collar','Hem tag','Sleeve','Label'];
const sizes = ['XS','S','M','L','XL','2XL','3XL','Custom'];
const tagTypes = ['Woven neck label','Printed neck label','Hang tag','Care label only','Custom patch','No label'];

const sizeCharts = {
  default: [
    {s:'XS',chest:'33-35',length:'27',shoulder:'16'},{s:'S',chest:'36-38',length:'28',shoulder:'17'},
    {s:'M',chest:'39-41',length:'29',shoulder:'18'},{s:'L',chest:'42-44',length:'30',shoulder:'19'},
    {s:'XL',chest:'45-47',length:'31',shoulder:'20'},{s:'2XL',chest:'48-50',length:'32',shoulder:'21'},
    {s:'3XL',chest:'51-53',length:'33',shoulder:'22'},
  ],
};

/* Garment SVG shapes */
const garmentShapes = {
  tee: `<path d="M40,20 L20,40 L40,50 L40,180 L160,180 L160,50 L180,40 L160,20 L130,35 Q100,45 70,35 Z" fill="FILL" stroke="STROKE" stroke-width="2"/>`,
  hoodie: `<path d="M40,20 L10,50 L35,60 L35,180 L165,180 L165,60 L190,50 L160,20 L130,38 Q100,50 70,38 Z M75,20 Q100,10 125,20 L130,38 Q100,30 70,38 Z" fill="FILL" stroke="STROKE" stroke-width="2"/>`,
  jacket: `<path d="M40,15 L10,45 L35,55 L35,185 L165,185 L165,55 L190,45 L160,15 L130,35 Q100,45 70,35 Z M85,15 L100,60 L115,15" fill="FILL" stroke="STROKE" stroke-width="2"/>`,
  pants: `<path d="M50,10 L50,120 L30,200 L80,200 L100,130 L120,200 L170,200 L150,120 L150,10 Z" fill="FILL" stroke="STROKE" stroke-width="2"/>`,
  shorts: `<path d="M50,10 L45,100 L30,140 L80,140 L100,90 L120,140 L170,140 L155,100 L150,10 Z" fill="FILL" stroke="STROKE" stroke-width="2"/>`,
  hat: `<ellipse cx="100" cy="130" rx="80" ry="15" fill="FILL" stroke="STROKE" stroke-width="2"/><path d="M30,130 Q30,50 100,45 Q170,50 170,130" fill="FILL" stroke="STROKE" stroke-width="2"/>`,
  sock: `<path d="M70,10 L70,120 Q70,160 110,170 Q150,175 155,145 L140,140 Q138,155 110,150 Q88,145 88,120 L88,10 Z" fill="FILL" stroke="STROKE" stroke-width="2"/>`,
  bag: `<rect x="40" y="40" width="120" height="150" rx="8" fill="FILL" stroke="STROKE" stroke-width="2"/><path d="M70,40 Q70,15 100,15 Q130,15 130,40" fill="none" stroke="STROKE" stroke-width="2"/>`,
  dress: `<path d="M75,15 L60,25 L68,70 L40,195 L160,195 L132,70 L140,25 L125,15 Q100,35 75,15 Z" fill="FILL" stroke="STROKE" stroke-width="2"/>`,
  blazer: `<path d="M40,15 L10,45 L35,55 L35,185 L165,185 L165,55 L190,45 L160,15 L130,30 L100,110 L70,30 Z M100,110 L100,185" fill="FILL" stroke="STROKE" stroke-width="2"/>`,
  skirt: `<path d="M65,20 L135,20 L135,35 L170,190 L30,190 L65,35 Z" fill="FILL" stroke="STROKE" stroke-width="2"/>`,
  jersey: `<path d="M40,20 L15,45 L38,55 L38,180 L162,180 L162,55 L185,45 L160,20 L130,35 Q100,45 70,35 Z" fill="FILL" stroke="STROKE" stroke-width="2"/>`,
};

function getShape(id) {
  if (id==='hoodie'||id==='sweatpants') return id==='hoodie' ? garmentShapes.hoodie : garmentShapes.pants;
  if (id==='tshirt'||id==='jersey') return id==='jersey' ? garmentShapes.jersey : garmentShapes.tee;
  if (id==='jacket') return garmentShapes.jacket;
  if (id==='pants'||id==='sweatpants') return garmentShapes.pants;
  if (id==='shorts') return garmentShapes.shorts;
  if (id==='hat') return garmentShapes.hat;
  if (id==='socks') return garmentShapes.sock;
  if (id==='bag') return garmentShapes.bag;
  if (garmentShapes[id]) return garmentShapes[id];
  return garmentShapes.tee;
}
