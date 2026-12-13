import type { Gender, Person, TreeData, Union } from '../types';

/**
 * A made-up family for trying the app: the Sharmas of Khurja and the Mishras
 * of Tulsipur, joined when Suresh Sharma married Meena Mishra. Nobody here is real.
 */

const SHARMA = { gotra: 'Bharadwaj', nativeVillage: 'Khurja, Bulandshahr, Uttar Pradesh', kuldevta: 'Shakumbhari Devi' };
const MISHRA = { gotra: 'Shandilya', nativeVillage: 'Tulsipur, Balrampur, Uttar Pradesh', kuldevta: 'Vindhyavasini Devi' };
const PANDEY = { gotra: 'Kashyap', nativeVillage: 'Mirzapur, Uttar Pradesh', kuldevta: 'Vindhyavasini Devi' };
const SHUKLA = { gotra: 'Garg', nativeVillage: 'Unnao, Uttar Pradesh', kuldevta: 'Chandrika Devi' };
const TIWARI = { gotra: 'Vatsa', nativeVillage: 'Gonda, Uttar Pradesh', kuldevta: 'Barahi Devi' };

type Row = [
  id: string,
  given: string,
  surname: string,
  nativeName: string,
  gender: Gender,
  birthDate: string,
  parents: string[],
  families: string[],
  more?: Partial<Person>,
];

const S = ['sharma'];
const M = ['mishra'];
const BOTH = ['sharma', 'mishra'];

const rows: Row[] = [
  // Sharma, first generation
  ['ramprasad', 'Ramprasad', 'Sharma', 'रामप्रसाद शर्मा', 'm', '1934-03-02', [], S, {
    ...SHARMA, deathDate: '2009-11-18', occupation: 'Headmaster', city: 'Khurja', rashi: 'Meen',
    bio: 'Headmaster of the inter college in Khurja for thirty-one years. Planted the neem tree that still shades the courtyard.',
  }],
  ['savitri', 'Savitri', 'Sharma', 'सावित्री शर्मा', 'f', '1938', [], S, {
    maidenName: 'Dixit', gotra: 'Upamanyu', nativeVillage: 'Hathras, Uttar Pradesh', city: 'Khurja', nickname: 'Amma',
    bio: 'Knows every wedding date in the family by heart. Her mango pickle recipe is the one everybody asks for.',
  }],

  // Sharma, second generation
  ['mahesh', 'Mahesh', 'Sharma', 'महेश शर्मा', 'm', '1958-07-21', ['ramprasad', 'savitri'], S, { ...SHARMA, occupation: 'Retired bank manager', city: 'Ghaziabad', rashi: 'Kark' }],
  ['kamla', 'Kamla', 'Sharma', 'कमला शर्मा', 'f', '1961-01-14', [], S, { maidenName: 'Upadhyay', gotra: 'Vashishtha', nativeVillage: 'Aligarh, Uttar Pradesh', occupation: 'Homemaker', city: 'Ghaziabad' }],
  ['sudha', 'Sudha', 'Pandey', 'सुधा पांडेय', 'f', '1960-10-05', ['ramprasad', 'savitri'], S, { ...SHARMA, maidenName: 'Sharma', occupation: 'Retired teacher', city: 'Lucknow' }],
  ['vinod', 'Vinod', 'Pandey', 'विनोद पांडेय', 'm', '1956-04-30', [], S, { ...PANDEY, occupation: 'Retired railway engineer', city: 'Lucknow' }],
  ['rekha', 'Rekha', 'Shukla', 'रेखा शुक्ला', 'f', '1963-08-09', ['ramprasad', 'savitri'], S, { ...SHARMA, maidenName: 'Sharma', occupation: 'Classical singer', city: 'Kanpur' }],
  ['anil', 'Anil', 'Shukla', 'अनिल शुक्ला', 'm', '1959-12-11', [], S, { ...SHUKLA, occupation: 'Advocate', city: 'Kanpur' }],
  ['suresh', 'Suresh', 'Sharma', 'सुरेश शर्मा', 'm', '1965-02-17', ['ramprasad', 'savitri'], S, { ...SHARMA, occupation: 'Civil engineer', city: 'Jaipur', rashi: 'Kumbh' }],
  ['meena', 'Meena', 'Sharma', 'मीना शर्मा', 'f', '1970-06-25', ['harishankar', 'shanti'], BOTH, { ...MISHRA, maidenName: 'Mishra', occupation: 'School principal', city: 'Jaipur' }],
  ['dinesh', 'Dinesh', 'Sharma', 'दिनेश शर्मा', 'm', '1968-09-03', ['ramprasad', 'savitri'], S, { ...SHARMA, occupation: 'Runs the family bookshop', city: 'Khurja', nickname: 'Dinu' }],
  ['anita', 'Anita', 'Sharma', 'अनीता शर्मा', 'f', '1970-05-12', [], S, { maidenName: 'Bajpai', gotra: 'Katyayan', deathDate: '1997-08-22', city: 'Khurja' }],
  ['rashmi', 'Rashmi', 'Sharma', 'रश्मि शर्मा', 'f', '1974-11-28', [], S, { maidenName: 'Awasthi', gotra: 'Gautam', nativeVillage: 'Etawah, Uttar Pradesh', occupation: 'Pharmacist', city: 'Khurja' }],

  // Sharma, third generation
  ['rajesh', 'Rajesh', 'Sharma', 'राजेश शर्मा', 'm', '1983-03-19', ['mahesh', 'kamla'], S, { ...SHARMA, occupation: 'Chartered accountant', city: 'Noida', nickname: 'Raju', visibility: { contact: 'family' } }],
  ['pooja', 'Pooja', 'Sharma', 'पूजा शर्मा', 'f', '1986-07-07', [], S, { maidenName: 'Chaturvedi', gotra: 'Atri', occupation: 'Interior designer', city: 'Noida' }],
  ['neha', 'Neha', 'Trivedi', 'नेहा त्रिवेदी', 'f', '1986-12-01', ['mahesh', 'kamla'], S, { ...SHARMA, maidenName: 'Sharma', occupation: 'Paediatrician', city: 'Pune' }],
  ['amit', 'Amit', 'Trivedi', 'अमित त्रिवेदी', 'm', '1984-02-23', [], S, { gotra: 'Sankritya', nativeVillage: 'Indore, Madhya Pradesh', occupation: 'Product manager', city: 'Pune' }],
  ['ankit', 'Ankit', 'Pandey', 'अंकित पांडेय', 'm', '1985-05-16', ['vinod', 'sudha'], S, { ...PANDEY, occupation: 'Army officer', city: 'Dehradun' }],
  ['shruti', 'Shruti', 'Pandey', 'श्रुति पांडेय', 'f', '1988-09-29', [], S, { maidenName: 'Joshi', gotra: 'Kaushik', occupation: 'Journalist', city: 'Dehradun' }],
  ['swati', 'Swati', 'Saxena', 'स्वाति सक्सेना', 'f', '1989-01-08', ['vinod', 'sudha'], S, { ...PANDEY, maidenName: 'Pandey', occupation: 'Architect', city: 'Bengaluru' }],
  ['gaurav', 'Gaurav', 'Saxena', 'गौरव सक्सेना', 'm', '1987-10-14', [], S, { occupation: 'Software engineer', city: 'Bengaluru', nativeVillage: 'Bareilly, Uttar Pradesh' }],
  ['karan', 'Karan', 'Shukla', 'करण शुक्ला', 'm', '1990-06-06', ['anil', 'rekha'], S, { ...SHUKLA, occupation: 'Tabla player', city: 'Mumbai' }],
  ['megha', 'Megha', 'Shukla', 'मेघा शुक्ला', 'f', '1993-03-27', [], S, { maidenName: 'Bhatt', gotra: 'Bhargava', occupation: 'Film editor', city: 'Mumbai' }],
  ['tanvi', 'Tanvi', 'Shukla', 'तन्वी शुक्ला', 'f', '1994-11-11', ['anil', 'rekha'], S, { ...SHUKLA, occupation: 'Doctoral student', city: 'Toronto', visibility: { contact: 'family' } }],
  ['rohit', 'Rohit', 'Sharma', 'रोहित शर्मा', 'm', '1994-04-18', ['dinesh', 'anita'], S, { ...SHARMA, occupation: 'Chef', city: 'Delhi', nickname: 'Bunty' }],
  ['sneha', 'Sneha', 'Sharma', 'स्नेहा शर्मा', 'f', '1996-08-02', [], S, { maidenName: 'Pathak', gotra: 'Parashar', occupation: 'Physiotherapist', city: 'Delhi' }],
  ['priya', 'Priya', 'Sharma', 'प्रिया शर्मा', 'f', '2001-02-09', ['dinesh', 'rashmi'], S, { ...SHARMA, occupation: 'Law student', city: 'Delhi', nickname: 'Pinky' }],
  ['arjun', 'Arjun', 'Sharma', 'अर्जुन शर्मा', 'm', '1995-09-12', ['suresh', 'meena'], BOTH, { ...SHARMA, occupation: 'Data engineer', city: 'Bengaluru', nickname: 'Chintu', rashi: 'Kanya', nakshatra: 'Hasta', instagram: 'arjun.builds', linkedin: 'arjun-sharma-example' }],
  ['ishita', 'Ishita', 'Sharma', 'इशिता शर्मा', 'f', '1997-04-04', [], BOTH, { maidenName: 'Dubey', gotra: 'Kaundinya', nativeVillage: 'Jabalpur, Madhya Pradesh', occupation: 'UX designer', city: 'Bengaluru' }],
  ['aditi', 'Aditi', 'Sharma', 'अदिति शर्मा', 'f', '1999-12-20', ['suresh', 'meena'], BOTH, { ...SHARMA, occupation: 'Medical resident', city: 'Jaipur', nickname: 'Gudiya', visibility: { contact: 'me' } }],

  // Sharma, fourth generation
  ['aarav', 'Aarav', 'Sharma', 'आरव शर्मा', 'm', '2012-05-30', ['rajesh', 'pooja'], S, { ...SHARMA, city: 'Noida' }],
  ['anvi', 'Anvi', 'Sharma', 'अन्वी शर्मा', 'f', '2015-10-17', ['rajesh', 'pooja'], S, { ...SHARMA, city: 'Noida' }],
  ['vivaan', 'Vivaan', 'Trivedi', 'विवान त्रिवेदी', 'm', '2016-01-26', ['amit', 'neha'], S, { city: 'Pune' }],
  ['ira', 'Ira', 'Trivedi', 'इरा त्रिवेदी', 'f', '2019-07-13', ['amit', 'neha'], S, { city: 'Pune' }],
  ['riya', 'Riya', 'Pandey', 'रिया पांडेय', 'f', '2018-03-08', ['ankit', 'shruti'], S, { ...PANDEY, city: 'Dehradun' }],
  ['kiaan', 'Kiaan', 'Pandey', 'कियान पांडेय', 'm', '2021-09-01', ['ankit', 'shruti'], S, { ...PANDEY, city: 'Dehradun' }],
  ['tara', 'Tara', 'Saxena', 'तारा सक्सेना', 'f', '2023-06-19', ['gaurav', 'swati'], S, { city: 'Bengaluru' }],
  ['advik', 'Advik', 'Sharma', 'अद्विक शर्मा', 'm', '2023-11-05', ['rohit', 'sneha'], S, { ...SHARMA, city: 'Delhi' }],
  ['kabir', 'Kabir', 'Sharma', 'कबीर शर्मा', 'm', '2022-02-14', ['arjun', 'ishita'], BOTH, { ...SHARMA, city: 'Bengaluru', nickname: 'Kabbu' }],
  ['myra', 'Myra', 'Sharma', 'मायरा शर्मा', 'f', '2024-08-27', ['arjun', 'ishita'], BOTH, { ...SHARMA, city: 'Bengaluru' }],

  // Mishra, first generation
  ['harishankar', 'Harishankar', 'Mishra', 'हरिशंकर मिश्रा', 'm', '1940-01-26', [], M, {
    ...MISHRA, occupation: 'Retired Sanskrit professor', city: 'Varanasi', nickname: 'Babuji', visibility: { contact: 'linked' },
    bio: 'Taught Sanskrit at the university for four decades and still recites the Ramcharitmanas every morning.',
  }],
  ['shanti', 'Shanti', 'Mishra', 'शांति मिश्रा', 'f', '1944', [], M, { maidenName: 'Ojha', gotra: 'Sandilya', deathDate: '2018-04-09', city: 'Varanasi' }],

  // Mishra, second generation
  ['prakash', 'Prakash', 'Mishra', 'प्रकाश मिश्रा', 'm', '1964-08-15', ['harishankar', 'shanti'], M, { ...MISHRA, occupation: 'Cardiologist', city: 'Lucknow' }],
  ['sunita', 'Sunita', 'Mishra', 'सुनीता मिश्रा', 'f', '1968-03-03', [], M, { maidenName: 'Shukla', gotra: 'Garg', occupation: 'Gynaecologist', city: 'Lucknow' }],
  ['lata', 'Lata', 'Tiwari', 'लता तिवारी', 'f', '1972-10-22', ['harishankar', 'shanti'], M, { ...MISHRA, maidenName: 'Mishra', occupation: 'Hindi lecturer', city: 'Prayagraj' }],
  ['rakesh', 'Rakesh', 'Tiwari', 'राकेश तिवारी', 'm', '1968-07-07', [], M, { ...TIWARI, occupation: 'District judge', city: 'Prayagraj' }],
  ['manoj', 'Manoj', 'Mishra', 'मनोज मिश्रा', 'm', '1976-12-31', ['harishankar', 'shanti'], M, { ...MISHRA, occupation: 'Hotel owner', city: 'Varanasi' }],
  ['kavita', 'Kavita', 'Mishra', 'कविता मिश्रा', 'f', '1980-05-05', [], M, { maidenName: 'Pandey', gotra: 'Kashyap', occupation: 'Kathak teacher', city: 'Varanasi' }],

  // Mishra, third generation
  ['vikram', 'Vikram', 'Mishra', 'विक्रम मिश्रा', 'm', '1990-02-11', ['prakash', 'sunita'], M, { ...MISHRA, occupation: 'Orthopaedic surgeon', city: 'Delhi', nickname: 'Vicky' }],
  ['nidhi', 'Nidhi', 'Mishra', 'निधि मिश्रा', 'f', '1992-06-18', [], M, { maidenName: 'Tripathi', gotra: 'Vatsa', occupation: 'Economist', city: 'Delhi' }],
  ['shreya', 'Shreya', 'Dwivedi', 'श्रेया द्विवेदी', 'f', '1993-09-09', ['prakash', 'sunita'], M, { ...MISHRA, maidenName: 'Mishra', occupation: 'Diplomat', city: 'Singapore', visibility: { identity: 'family' } }],
  ['varun', 'Varun', 'Dwivedi', 'वरुण द्विवेदी', 'm', '1991-01-21', [], M, { gotra: 'Bharadwaj', occupation: 'Investment analyst', city: 'Singapore' }],
  ['mohit', 'Mohit', 'Tiwari', 'मोहित तिवारी', 'm', '1996-04-01', ['rakesh', 'lata'], M, { ...TIWARI, occupation: 'Civil servant', city: 'Bhopal', nickname: 'Monu' }],
  ['isha', 'Isha', 'Tiwari', 'ईशा तिवारी', 'f', '1999-08-24', ['rakesh', 'lata'], M, { ...TIWARI, occupation: 'Cricketer', city: 'Prayagraj' }],
  ['aryan', 'Aryan', 'Mishra', 'आर्यन मिश्रा', 'm', '2005-03-15', ['manoj', 'kavita'], M, { ...MISHRA, occupation: 'Engineering student', city: 'Kanpur' }],
  ['diya', 'Diya', 'Mishra', 'दीया मिश्रा', 'f', '2010-10-30', ['manoj', 'kavita'], M, { ...MISHRA, city: 'Varanasi' }],

  // Mishra, fourth generation
  ['reyansh', 'Reyansh', 'Mishra', 'रेयांश मिश्रा', 'm', '2019-12-12', ['vikram', 'nidhi'], M, { ...MISHRA, city: 'Delhi' }],
  ['saanvi', 'Saanvi', 'Mishra', 'सान्वी मिश्रा', 'f', '2022-05-21', ['vikram', 'nidhi'], M, { ...MISHRA, city: 'Delhi' }],
];

const marriages: [a: string, b: string, year: string][] = [
  ['ramprasad', 'savitri', '1956'],
  ['mahesh', 'kamla', '1981'],
  ['vinod', 'sudha', '1983'],
  ['anil', 'rekha', '1988'],
  ['suresh', 'meena', '1993'],
  ['dinesh', 'anita', '1992'],
  ['dinesh', 'rashmi', '1999'],
  ['rajesh', 'pooja', '2010'],
  ['amit', 'neha', '2013'],
  ['ankit', 'shruti', '2015'],
  ['gaurav', 'swati', '2019'],
  ['karan', 'megha', '2021'],
  ['rohit', 'sneha', '2021'],
  ['arjun', 'ishita', '2020'],
  ['harishankar', 'shanti', '1962'],
  ['prakash', 'sunita', '1988'],
  ['rakesh', 'lata', '1994'],
  ['manoj', 'kavita', '2003'],
  ['vikram', 'nidhi', '2017'],
  ['varun', 'shreya', '2022'],
];

const BLOOD = ['B+', 'O+', 'A+', 'AB+', 'O-', 'B+', 'A-', 'O+'];

function buildPeople(): Person[] {
  return rows.map(([id, given, surname, nativeName, gender, birthDate, parents, families, more], i) => {
    const year = +birthDate.slice(0, 4);
    const adult = year <= 2006 && !more?.deathDate;
    const person: Person = { id, given, surname, nativeName, gender, birthDate, parents, families, bloodGroup: BLOOD[i % BLOOD.length] };
    if (adult) {
      // Made-up placeholder numbers.
      person.phone = `+91 90000 ${String(10000 + i * 137).slice(0, 5)}`;
      person.whatsapp = person.phone;
      if (year >= 1955) person.email = `${given}.${surname}@example.com`.toLowerCase();
    }
    return { ...person, ...more };
  });
}

export function sampleData(): TreeData {
  const unions: Union[] = marriages.map(([a, b, marriedOn]) => ({ id: `u_${a}_${b}`, a, b, marriedOn }));
  return {
    version: 1,
    people: buildPeople(),
    unions,
    families: [
      { id: 'sharma', name: 'Sharma', nativeName: 'शर्मा परिवार', color: 'marigold', admins: ['arjun', 'mahesh'] },
      { id: 'mishra', name: 'Mishra', nativeName: 'मिश्रा परिवार', color: 'teal', admins: ['prakash'] },
    ],
    links: [['sharma', 'mishra']],
    meId: 'arjun',
  };
}
