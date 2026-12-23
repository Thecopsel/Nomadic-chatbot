import {fold} from './language.js';
const groups={
 greeting:['Сайн уу','Сайн байна уу','Сайнуу','sainbainuu','hi','hello','hey','sn u','sn bnu','Өглөөний мэнд','Өдрийн мэнд','Оройн мэнд'],
 thanks:['Баярлалаа','Баярлаа','thank you','thanks','tnx'],
 bye:['Баяртай','bye','goodbye'],
 human:['Хүнтэй ярих','Ажилтантай ярих','Админтай ярих','Хүнтэй холбогдох','Ажилтантай холбогдох','Хүн холбож өг','Хүнтэй яримаар','Ажилтантай яримаар','Ажилтантай холбогдмоор','Ажилтан','Ажилтан холбож өг','Оператор','Админ','Ажилтантай чатлах','ajiltai holbogdoh'],
 unclear:['Ойлгосонгүй','Ойлгохгүй байна','Ойлгомжгүй байна','Юу гэж бган','Дахин тайлбарла','Дахин хэлээч'],
 complaint:['Буруу хариу','Буруу хариуллаа','Худлаа','Худлаа хариуллаа','Ёстой муу','Уурлаж байна'],
 ack:['За','ok','okay','окей','Ойлголоо','Боллоо','Болсон','Тийм'],
 no:['Үгүй','Үгээ','Болъё','Хэрэггүй','ugui','boliyo'],
 buy:['Авъя','Авна','Захиалъя'],
 identity:['Чи хүн үү','Чи бот уу','Хүн үү','Бот уу','chi hun uu','chi bot uu'],
 reference:['Энэ','Тэр','Энэ нь','Тэр нь']
};
const NOT_CLEAR=['Яг юуг асууснаа арай өөрөөр бичээд өгөөч, би буруу ойлгочихвий. Доорхоос сонгож ч болно.','Уучлаарай, санааг тань бүрэн барьсангүй. Загвар, үнэ, размер, хүргэлтийн аль нь сонирхолтой байна вэ?','Би гутлынхаа талаар л сайн мэднэ дээ. Юу мэдмээр байгаагаа нэг өгүүлбэрээр бичээрэй, эсвэл доорхоос сонгоорой.'];
/** Asks again like a person would, with the usual topics one tap away. */
export const clarify=(pick=0)=>({text:NOT_CLEAR[pick%NOT_CLEAR.length],preserveDetails:true,quickReplies:['Загвар, үнэ, размер','Захиалга өгөх','Хаяг хаана вэ?','Ажилтантай холбогдох'].map(title=>({title}))});
const sets=Object.fromEntries(Object.entries(groups).map(([key,values])=>[key,new Set(values.map(fold))]));
export const isStaffRequest=text=>sets.human.has(fold(text));
export function socialReply(text,context){
 const q=fold(text),is=group=>sets[group].has(q);
 if(is('greeting'))return {group:'greeting',text:'Сайн байна уу! Nomadicstep-ийн автомат туслах байна. Ямар загвар сонирхож байна вэ?',quickReplies:['Ямар загварууд байна','Захиалга өгөх','Хаяг хаана вэ?','Ажилтантай холбогдох'].map(title=>({title}))};
 if(is('thanks'))return {group:'thanks',text:'Зүгээр ээ! Өөр асуух зүйл байвал хэлээрэй.'};
 if(is('bye'))return {group:'bye',text:'Баяртай! Сайхан өдөр өнгөрүүлээрэй.'};
 if(is('identity'))return {text:'Би Nomadicstep-ийн автомат туслах. Загвар, үнэ, размерын талаар асууж болно. Ажилтантай ярилцах бол 9152 0402 дугаараар холбогдоорой.'};
 if(is('human'))return {text:'Ажилтантай 9152 0402 дугаараар холбогдоорой. Загварын нэр, асуултаа бэлдчихвэл илүү амар байх болно.'};
 if(is('unclear'))return {text:'Дахиад товч тайлбарлая. Та үнэ, размер эсвэл хүргэлтийн алийг нь асууж байна вэ?'};
 if(is('complaint'))return {text:'Мэдээлэл зөрсөн бол тодруулъя. Яг аль хариулт тохироогүйг хэлж өгнө үү? Ажилтнаас лавлах бол 9152 0402.'};
 if(is('no'))return {text:'За, өөр сонголт харъя. Ямар загвар эсвэл өнгө сонирхож байна вэ?',resetContext:true};
 if(is('ack')){
  // A plain "за" needs no AI, but "тийм" may answer the bot's own question.
  const group=/^ti+m$/.test(q)?undefined:'ack';
  if(context?.choices)return {group,text:'Жагсаалтаас загварын нэр эсвэл дугаарыг бичээрэй.'};
  if(context?.selected||context?.catalogModel)return {group,text:'За. Энэ загварын үнэ, размер эсвэл зургийн алийг нь үзэх вэ?'};
  return {group,text:'За. Ямар загвар эсвэл мэдээлэл хэрэгтэй вэ?'};
 }
 if(is('buy'))return {text:'Ямар загвар, размер авах вэ? Захиалгаа ажилтантай 9152 0402 дугаараар баталгаажуулаарай.'};
 if(is('reference')&&!context?.selected&&!context?.catalogModel)return {text:'Аль загварыг хэлж байна вэ? Нэр эсвэл өнгийг нь бичээрэй.'};
 return null;
}
