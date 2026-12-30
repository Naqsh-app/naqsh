// The shelf: free books that may be downloaded by everyone. Each entry was checked on 2026-12-23 on the author's or
// publisher's own site: the licence was read there or inside the file (licenceAt), and the whole file was downloaded
// from url. bytes, pages and sha256 come from that download. We only link; the file goes from the publisher to the user.
//
// changes: the author replaces the file at this address from time to time. Then the checksum cannot be demanded, and the
// download checks the type, the size range and the end of the file instead.
import type { ShelfBook } from '@shared/api'

export interface Source extends Omit<ShelfBook, 'megabytes' | 'state' | 'progress'> {
  url: string
  licenceAt: string // where the licence is stated
  bytes: number
  sha256: string
  changes?: boolean
  language?: 'French' | 'Arabic' // English when not given
  topics: string[] // what someone would search for, besides the title
}
const openstax = (slug: string): string => `https://openstax.org/details/books/${slug}`
const assets = 'https://assets.openstax.org/oscms-prodcms/media/documents/'
const fiore = 'https://www.dissidents.com/' // one page for all his books; each home needs its own address, because the AI names a book by it

export const BOOKS: Source[] = [
  // ---------- programming ----------
  { id: 'python-for-everybody', title: 'Python for Everybody', authors: ['Charles R. Severance'], field: 'Programming', level: 'start', why: 'Your first Python programs that read files, web pages and databases.',
    licence: 'CC BY-NC-SA 3.0', licenceAt: 'https://github.com/csev/py4e/blob/master/book3/AB-copyright.mkd', home: 'https://www.py4e.com/book', url: 'https://do1.dr-chuck.com/pythonlearn/EN_us/pythonlearn.epub', kind: 'epub',
    bytes: 4513995, sha256: 'a6d26ec864d932a5aa92191574f8ad14497b68f6adc016437a99ab72246fa249', changes: true, topics: ['python', 'learn programming', 'learn to code', 'web scraping', 'sqlite', 'data analysis', 'automation script'] },
  { id: 'eloquent-javascript', title: 'Eloquent JavaScript', authors: ['Marijn Haverbeke'], field: 'Programming', level: 'start', why: 'Interactive web pages, small games and servers in JavaScript.',
    licence: 'CC BY-NC 3.0', licenceAt: 'https://eloquentjavascript.net/', home: 'https://eloquentjavascript.net/', url: 'https://eloquentjavascript.net/Eloquent_JavaScript.epub', kind: 'epub',
    bytes: 1376256, sha256: 'd822672700433adc6202f9c04d74a0099a9699c31aaf5f6836a33176093554d0', changes: true, topics: ['javascript', 'node.js', 'web development', 'web app', 'website', 'browser game', 'dom', 'frontend'] },
  { id: 'beej-c', title: "Beej's Guide to C Programming", authors: ['Brian "Beej Jorgensen" Hall'], field: 'Programming', level: 'next', why: 'Programs in C, the language of small devices and operating systems.',
    licence: 'CC BY-NC-ND 3.0', licenceAt: 'https://beej.us/guide/bgc/html/split/foreword.html', home: 'https://beej.us/guide/bgc/', url: 'https://beej.us/guide/bgc/pdf/bgc_a4_c_1.pdf', kind: 'pdf', pages: 332,
    bytes: 1451877, sha256: 'c0719f4fe0564c37651d737001002a80ac416dbeae9c62a1ad928dad92aac1b6', changes: true, topics: ['c programming', 'c language', 'pointers', 'memory management', 'malloc'] },
  { id: 'comprehensive-rust', title: 'Comprehensive Rust', authors: ['Android team at Google'], field: 'Programming', level: 'next', why: 'Fast and safe programs in Rust, up to Android and bare metal.',
    licence: 'CC BY 4.0', licenceAt: 'https://github.com/google/comprehensive-rust#license', home: 'https://google.github.io/comprehensive-rust/', url: 'https://google.github.io/comprehensive-rust/comprehensive-rust.pdf', kind: 'pdf', pages: 937,
    bytes: 2954910, sha256: '639e8a8781c45a0270051167b8456b598a7969cd08f62031e2040892e2048f65', changes: true, topics: ['rust', 'ownership borrowing', 'memory safety'] },
  { id: 'pro-git', title: 'Pro Git', authors: ['Scott Chacon', 'Ben Straub'], field: 'Programming', level: 'start', why: 'Keep every version of your project with Git, and work on it with others.',
    licence: 'CC BY-NC-SA 3.0', licenceAt: 'https://git-scm.com/book/en/v2', home: 'https://git-scm.com/book/en/v2', url: 'https://github.com/progit/progit2/releases/download/2.1.450/progit.epub', kind: 'epub',
    bytes: 13986361, sha256: 'ed3e5e9f5b7da9c05fae7ac2fcfaaa887e5df196a4a07b59ffed832818f73ae1', topics: ['git', 'github', 'version control', 'branching merging'] },
  { id: 'linux-command-line', title: 'The Linux Command Line', authors: ['William Shotts'], field: 'Programming', level: 'start', why: 'Use the terminal, write shell scripts, and run your own server or Raspberry Pi.',
    licence: 'CC BY-NC-ND 3.0', licenceAt: 'https://linuxcommand.org/tlcl.php', home: 'https://linuxcommand.org/tlcl.php', url: 'https://sourceforge.net/projects/linuxcommand/files/TLCL/25.12/TLCL-25.12A.pdf/download', kind: 'pdf', pages: 597,
    bytes: 6519800, sha256: 'c6c564db237ea1d5f5758c5a0df5d8c804041ef483585259687d04d9ecf2cd05', topics: ['linux', 'command line', 'terminal', 'bash', 'shell script', 'raspberry pi'] },
  { id: 'cours-de-python', title: 'Cours de Python', authors: ['Patrick Fuchs', 'Pierre Poulain'], field: 'Programming', level: 'start', why: 'In French: Python from the first line to data analysis in science.', language: 'French',
    licence: 'CC BY-SA 3.0 FR', licenceAt: 'https://python.sdv.u-paris.fr/', home: 'https://python.sdv.u-paris.fr/', url: 'https://python.sdv.u-paris.fr/cours-python.pdf', kind: 'pdf', pages: 407,
    bytes: 8470298, sha256: '019c7a09a39b78d5b5d9aa210a82716b064bf62b1f5b40f26092f9f05c769002', changes: true, topics: ['python', 'apprendre python', 'programmation', 'programmation python'] },
  { id: 'python-arabic', title: 'البرمجة بلغة بايثون', authors: ['Lisa Tagliaferri'], field: 'Programming', level: 'start', why: 'In Arabic: learn to write and repair programs in Python.', language: 'Arabic',
    licence: 'CC BY-NC-SA 4.0', licenceAt: 'https://academy.hsoub.com/files/15-%D8%A7%D9%84%D8%A8%D8%B1%D9%85%D8%AC%D8%A9-%D8%A8%D9%84%D8%BA%D8%A9-%D8%A8%D8%A7%D9%8A%D8%AB%D9%88%D9%86/', home: 'https://academy.hsoub.com/files/15-%D8%A7%D9%84%D8%A8%D8%B1%D9%85%D8%AC%D8%A9-%D8%A8%D9%84%D8%BA%D8%A9-%D8%A8%D8%A7%D9%8A%D8%AB%D9%88%D9%86/',
    url: 'https://academy.hsoub.com/files/15-%D8%A7%D9%84%D8%A8%D8%B1%D9%85%D8%AC%D8%A9-%D8%A8%D9%84%D8%BA%D8%A9-%D8%A8%D8%A7%D9%8A%D8%AB%D9%88%D9%86/?do=download', kind: 'pdf', pages: 438,
    bytes: 4758979, sha256: '983262767e65acea20775d907af122caf16c44db65aea16eb053bcfb5739e958', topics: ['python', 'بايثون', 'تعلم البرمجة'] },
  { id: 'javascript-arabic', title: 'البرمجة بلغة جافاسكربت', authors: ['Marijn Haverbeke'], field: 'Programming', level: 'start', why: 'In Arabic: Eloquent JavaScript, for web pages, games and servers.', language: 'Arabic',
    licence: 'CC BY-NC-SA 4.0', licenceAt: 'https://academy.hsoub.com/files/27-%D8%A7%D9%84%D8%A8%D8%B1%D9%85%D8%AC%D8%A9-%D8%A8%D9%84%D8%BA%D8%A9-%D8%AC%D8%A7%D9%81%D8%A7%D8%B3%D9%83%D8%B1%D8%A8%D8%AA/', home: 'https://academy.hsoub.com/files/27-%D8%A7%D9%84%D8%A8%D8%B1%D9%85%D8%AC%D8%A9-%D8%A8%D9%84%D8%BA%D8%A9-%D8%AC%D8%A7%D9%81%D8%A7%D8%B3%D9%83%D8%B1%D8%A8%D8%AA/',
    url: 'https://academy.hsoub.com/files/27-%D8%A7%D9%84%D8%A8%D8%B1%D9%85%D8%AC%D8%A9-%D8%A8%D9%84%D8%BA%D8%A9-%D8%AC%D8%A7%D9%81%D8%A7%D8%B3%D9%83%D8%B1%D8%A8%D8%AA/?do=download', kind: 'pdf', pages: 473,
    bytes: 5828255, sha256: '573d348fec8c89082aa61dbab4d87dbe98f975102fad00fb809eaf399a3fcb9e', topics: ['javascript', 'جافاسكربت', 'تطوير الويب'] },

  // ---------- computer systems ----------
  { id: 'algorithms-erickson', title: 'Algorithms', authors: ['Jeff Erickson'], field: 'Computer systems', level: 'next', why: 'Find routes, plan and search quickly: choose the right algorithm and know why it works.',
    licence: 'CC BY 4.0', licenceAt: 'https://jeffe.cs.illinois.edu/teaching/algorithms/', home: 'https://jeffe.cs.illinois.edu/teaching/algorithms/', url: 'https://jeffe.cs.illinois.edu/teaching/algorithms/book/Algorithms-JeffE.pdf', kind: 'pdf', pages: 472,
    bytes: 25055430, sha256: '00295b82ff725c52a71351a0bb1ee1bdb1584e594a62395d3fb382aefd0f4d42', topics: ['algorithm design', 'dynamic programming', 'recursion', 'graph algorithms', 'shortest path', 'backtracking', 'greedy algorithms'] },
  { id: 'open-data-structures', title: 'Open Data Structures', authors: ['Pat Morin'], field: 'Computer systems', level: 'next', why: 'Lists, trees and hash tables, so your program stays fast when its data grows.',
    licence: 'CC BY 2.5 CA', licenceAt: 'https://opendatastructures.org/', home: 'https://opendatastructures.org/', url: 'https://opendatastructures.org/ods-python.pdf', kind: 'pdf', pages: 326,
    bytes: 1457027, sha256: '2bdd7e8129fff83daf04cd594fce5236d72b1d8b8c72832fde22ea762a7e014f', topics: ['data structures', 'hash table', 'linked list', 'binary search tree', 'heap'] },
  { id: 'think-os', title: 'Think OS', authors: ['Allen B. Downey'], field: 'Computer systems', level: 'start', why: 'A short look at what the operating system does while your program runs.',
    licence: 'CC BY-NC-SA 4.0', licenceAt: 'https://greenteapress.com/thinkos/html/index.html', home: 'https://greenteapress.com/wp/think-os/', url: 'https://greenteapress.com/thinkos/thinkos.pdf', kind: 'pdf', pages: 99,
    bytes: 368105, sha256: 'a2fc778e3e8bb763d245c9d299e93c88b218cbd891a68b0575e4a5db4b64afc6', topics: ['operating system', 'processes threads', 'virtual memory', 'multithreading', 'semaphore'] },
  { id: 'beej-network', title: "Beej's Guide to Network Programming", authors: ['Brian "Beej Jorgensen" Hall'], field: 'Computer systems', level: 'next', why: 'Programs that talk to each other over a network, such as a chat or a small server.',
    licence: 'CC BY-NC-ND 3.0', licenceAt: 'https://beej.us/guide/bgnet/html/split/intro.html', home: 'https://beej.us/guide/bgnet/', url: 'https://beej.us/guide/bgnet/pdf/bgnet_a4_c_1.pdf', kind: 'pdf', pages: 126,
    bytes: 645322, sha256: '29866bf2712993fbf7fc05b9c99a1cbaee1a9fed6a451349feb07489dbcb6a4d', changes: true, topics: ['network programming', 'sockets', 'tcp server', 'udp', 'chat server', 'client server'] },
  { id: 'computer-networks', title: 'An Introduction to Computer Networks', authors: ['Peter L. Dordal'], field: 'Computer systems', level: 'next', why: 'How the internet carries your data, and why a connection is slow or breaks.',
    licence: 'CC BY-NC-ND 3.0', licenceAt: 'https://intronetworks.cs.luc.edu/', home: 'https://intronetworks.cs.luc.edu/', url: 'https://intronetworks.cs.luc.edu/current2/ComputerNetworks.epub', kind: 'epub',
    bytes: 4946101, sha256: '5e16d80d9d39c51104959efcd9852de93ab32174911579f76b4be75ddf68ba81', changes: true, topics: ['computer networking', 'tcp ip', 'internet protocol', 'routing', 'wifi', 'ethernet', 'network security'] },
  { id: 'postgresql-manual', title: 'PostgreSQL 18 Documentation', authors: ['The PostgreSQL Global Development Group'], field: 'Computer systems', level: 'next', why: 'Store the data of your app in a real database. Begin with the tutorial in part I, it teaches SQL.',
    licence: 'PostgreSQL Licence', licenceAt: 'https://www.postgresql.org/about/licence/', home: 'https://www.postgresql.org/docs/', url: 'https://www.postgresql.org/files/documentation/pdf/18/postgresql-18-A4.pdf', kind: 'pdf', pages: 3178,
    bytes: 15944094, sha256: '58311c9709cf28503cd9f58b85f3918d643b81d1503aeecbe96d0ebb1c175ca8', changes: true, topics: ['database', 'sql', 'postgres', 'relational database', 'database design', 'queries'] },

  // ---------- electronics ----------
  { id: 'dc-circuits', title: 'DC Electrical Circuit Analysis', authors: ['James M. Fiore'], field: 'Electronics', level: 'start', why: 'Work out voltages and currents, so your first circuit works and does not burn.',
    licence: 'CC BY-NC-SA 3.0', licenceAt: `${fiore}books.htm`, home: `${fiore}books.htm#dc`, url: `${fiore}resources/DCElectricalCircuitAnalysis.pdf`, kind: 'pdf', pages: 374,
    bytes: 7439324, sha256: '02fd707ef19d58d56bda0e7d413dbcef12db68ef6752ce825b5b7a5a596da6e6', changes: true, topics: ['electronics', 'electric circuits', 'circuit analysis', 'ohms law', 'resistors', 'voltage divider', 'kirchhoff'] },
  { id: 'op-amps', title: 'Operational Amplifiers & Linear Integrated Circuits', authors: ['James M. Fiore'], field: 'Electronics', level: 'next', why: 'Amplify and filter small signals from sensors, microphones and instruments.',
    licence: 'CC BY-NC-SA 3.0', licenceAt: `${fiore}books.htm`, home: `${fiore}books.htm#opamps`, url: `${fiore}resources/OperationalAmplifiersAndLinearICs_3E.pdf`, kind: 'pdf', pages: 589,
    bytes: 13742695, sha256: 'c2dc2fa3ee327cfb3628bc36a4c85261aba388ca08ac966225a25926ae3907a6', changes: true, topics: ['op amp', 'amplifier', 'analog electronics', 'active filter', 'oscillator', 'audio amplifier'] },
  { id: 'embedded-controllers', title: 'Embedded Controllers Using C and Arduino', authors: ['James M. Fiore'], field: 'Electronics', level: 'start', why: 'Program an Arduino to read sensors and drive lights and motors.',
    licence: 'CC BY-NC-SA 3.0', licenceAt: `${fiore}books.htm`, home: `${fiore}books.htm#embedded`, url: `${fiore}resources/EmbeddedControllers.pdf`, kind: 'pdf', pages: 166,
    bytes: 2441952, sha256: 'a641a83dbea6dfef6ed20fda9d07d21c6b4ec99a408ca675baae7166482fbb3f', changes: true, topics: ['arduino', 'microcontroller', 'embedded systems', 'embedded programming', 'sensors', 'pwm', 'motor driver'] },
  { id: 'freertos', title: 'Mastering the FreeRTOS Real Time Kernel', authors: ['Richard Barry', 'The FreeRTOS team'], field: 'Electronics', level: 'next', why: 'Let a small device do several things on time, with tasks, queues and interrupts.',
    licence: 'CC BY-SA 4.0', licenceAt: 'https://github.com/FreeRTOS/FreeRTOS-Kernel-Book/blob/main/LICENSE-SUMMARY', home: 'https://github.com/FreeRTOS/FreeRTOS-Kernel-Book', url: 'https://github.com/FreeRTOS/FreeRTOS-Kernel-Book/releases/download/V1.1.0/Mastering-the-FreeRTOS-Real-Time-Kernel.v1.1.0.pdf', kind: 'pdf', pages: 304,
    bytes: 7787330, sha256: '577ff48cdc02c8bb1b538fdb37bd90bd0b61efc6017d04f13d47fa0d106d78b8', topics: ['freertos', 'rtos', 'real time operating system', 'esp32', 'embedded systems', 'interrupts'] },

  // ---------- control, signals, robotics ----------
  { id: 'feedback-systems', title: 'Feedback Systems', authors: ['Karl J. Åström', 'Richard M. Murray'], field: 'Control engineering', level: 'next', why: 'Keep a drone level, a room warm or a pendulum upright, and prove that it stays stable.',
    licence: 'Free to read for personal use, with the permission of Princeton University Press', licenceAt: 'https://fbswiki.org/wiki/index.php/Feedback_Systems:_An_Introduction_for_Scientists_and_Engineers', home: 'https://fbswiki.org/wiki/index.php/Feedback_Systems:_An_Introduction_for_Scientists_and_Engineers', url: 'https://www.cds.caltech.edu/~murray/books/AM08/pdf/fbs-public_24Jul2020.pdf', kind: 'pdf', pages: 573,
    bytes: 34553732, sha256: 'e2fa6992fe5a4773e0e8857b90a4d7d1aa10af0a48fb3b8d45e6f7c1d8bad7ec', topics: ['control theory', 'control engineering', 'control systems', 'feedback control', 'pid', 'pid controller', 'stability', 'state feedback', 'inverted pendulum', 'transfer function', 'cruise control', 'drone', 'balancing robot'] },
  { id: 'controls-frc', title: 'Controls Engineering in the FIRST Robotics Competition', authors: ['Tyler Veness'], field: 'Control engineering', level: 'next', why: 'Make a robot hold a speed or follow a path, with code and models that students use.',
    licence: 'CC BY-SA 4.0', licenceAt: 'https://github.com/calcmogul/controls-engineering-in-frc#licensing', home: 'https://github.com/calcmogul/controls-engineering-in-frc', url: 'https://file.tavsys.net/control/controls-engineering-in-frc.pdf', kind: 'pdf', pages: 376,
    bytes: 10105747, sha256: 'c6bd1f1ec8003ddf14388e6833a892b79553aa2cd7641e4d745067aa8d12487a', changes: true, topics: ['control engineering', 'pid', 'pid controller', 'state space', 'lqr', 'kalman filter', 'motor control', 'trajectory', 'robot control'] },
  { id: 'think-dsp', title: 'Think DSP', authors: ['Allen B. Downey'], field: 'Signals', level: 'start', why: 'Take sound apart, clean it and make your own, with short Python programs.',
    licence: 'CC BY-NC-SA 4.0', licenceAt: 'https://greenteapress.com/thinkdsp/html/index.html', home: 'https://greenteapress.com/wp/think-dsp/', url: 'https://greenteapress.com/thinkdsp/thinkdsp.pdf', kind: 'pdf', pages: 153,
    bytes: 4276930, sha256: 'db7e01991f83f66d8e93aefd53bed4af235b7439e536cd937e657df89e37afec', changes: true, topics: ['signal processing', 'digital signal processing', 'fourier transform', 'fft', 'spectrum', 'audio', 'noise', 'digital filter', 'synthesizer'] },
  { id: 'modern-robotics', title: 'Modern Robotics', authors: ['Kevin M. Lynch', 'Frank C. Park'], field: 'Robotics', level: 'next', why: 'Plan and control how a robot arm or a wheeled robot moves.',
    licence: 'Free preprint from the authors, for personal use', licenceAt: 'https://hades.mech.northwestern.edu/images/0/0c/MR-tablet-v2.pdf', home: 'https://hades.mech.northwestern.edu/index.php/Modern_Robotics', url: 'https://hades.mech.northwestern.edu/images/0/0c/MR-tablet-v2.pdf', kind: 'pdf', pages: 644,
    bytes: 7330664, sha256: 'f44cde1b1b8ee614c4ad8141e29d306fa0eabce6d85000fde0d69d9dd2aad588', topics: ['robotics', 'robot arm', 'manipulator', 'kinematics', 'inverse kinematics', 'motion planning', 'wheeled robot', 'mobile robot', 'grasping'] },

  // ---------- machine learning ----------
  { id: 'dive-into-deep-learning', title: 'Dive into Deep Learning: Basics', authors: ['Alexander J. Smola', 'Aston Zhang', 'Zachary C. Lipton', 'Mu Li'], field: 'Machine learning', level: 'start', why: 'Train your first neural networks in PyTorch, with code beside every idea.',
    licence: 'CC BY-SA 4.0', licenceAt: 'https://d2l.ai/', home: 'https://d2l.ai/', url: 'https://d2l.ai/pdf/parts/Dive-into-Deep-Learning-basics-pytorch.pdf', kind: 'pdf', pages: 612,
    bytes: 20976293, sha256: 'a024f0044c201f56a95ea5195be36c8bdaf8b328ab157fcf73af153fdbeabc63', changes: true, topics: ['machine learning', 'deep learning', 'neural network', 'pytorch', 'image classifier', 'image classification', 'linear regression'] },
  { id: 'understanding-deep-learning', title: 'Understanding Deep Learning', authors: ['Simon J. D. Prince'], field: 'Machine learning', level: 'next', why: 'Understand the networks behind chatbots and image generators, in clear pictures.',
    licence: 'CC BY-NC-ND 4.0', licenceAt: 'https://github.com/udlbook/udlbook/blob/main/LICENSE', home: 'https://udlbook.github.io/udlbook/', url: 'https://github.com/udlbook/udlbook/releases/download/v5.0.3/UnderstandingDeepLearning_02_09_26_C.pdf', kind: 'pdf', pages: 541,
    bytes: 22344992, sha256: 'f8237d393163900fa8e43210e680a3f987b45ccac7750b372e156fae3df0bf32', topics: ['deep learning', 'neural network', 'transformers', 'large language model', 'attention', 'diffusion models', 'convolutional network', 'reinforcement learning', 'gan'] },
  { id: 'mathematics-for-ml', title: 'Mathematics for Machine Learning', authors: ['Marc Peter Deisenroth', 'A. Aldo Faisal', 'Cheng Soon Ong'], field: 'Machine learning', level: 'next', why: 'The linear algebra, calculus and probability that machine learning is made of.',
    licence: 'Free to view and download for personal use', licenceAt: 'https://mml-book.github.io/', home: 'https://mml-book.github.io/', url: 'https://mml-book.github.io/book/mml-book.pdf', kind: 'pdf', pages: 417,
    bytes: 17565898, sha256: '3f87b70c64a35d30ec4e565b4d5cfd18fe913002d3b3bed44691c7d0838911bc', changes: true, topics: ['machine learning math', 'machine learning', 'vector calculus', 'matrix decomposition', 'principal component analysis', 'gradient'] },
  { id: 'deepmath', title: 'Deepmath : Mathématiques des réseaux de neurones', authors: ['Arnaud Bodin', 'François Recher'], field: 'Machine learning', level: 'next', why: 'In French: the mathematics of neural networks, step by step, with programs.', language: 'French',
    licence: 'CC BY-NC-SA 4.0', licenceAt: 'https://github.com/exo7math/deepmath-exo7', home: 'https://exo7.emath.fr/', url: 'https://exo7.emath.fr/cours/livre-deepmath.pdf', kind: 'pdf', pages: 334,
    bytes: 27763061, sha256: 'b4458d472b3a9a8d3389260f2de23e2d4eeaa99b8c0c289bbec14bf229289402', changes: true, topics: ['réseaux de neurones', 'apprentissage profond', 'apprentissage automatique', 'neural network', 'tensorflow'] },

  // ---------- mathematics and physics ----------
  { id: 'calculus-made-easy', title: 'Calculus Made Easy', authors: ['Silvanus P. Thompson'], field: 'Mathematics', level: 'start', why: 'The idea of rates and sums in friendly words, enough to read an engineering book.',
    licence: 'Public domain', licenceAt: 'https://www.gutenberg.org/ebooks/33283', home: 'https://www.gutenberg.org/ebooks/33283', url: 'https://www.gutenberg.org/files/33283/33283-pdf.pdf', kind: 'pdf', pages: 292,
    bytes: 1298365, sha256: '0a6957ae86625bbabcb71e070ef32e5dc7197cebb8bf90f0275caab45e71baf6', changes: true, topics: ['calculus', 'derivative', 'integral', 'differentiation'] },
  { id: 'calculus-1', title: 'Calculus Volume 1', authors: ['Gilbert Strang', 'Edwin Herman'], field: 'Mathematics', level: 'start', why: 'A full first calculus course with many worked examples, for anything that moves or changes.',
    licence: 'CC BY-NC-SA 4.0', licenceAt: openstax('calculus-volume-1'), home: openstax('calculus-volume-1'), url: `${assets}calculus-volume-1_-_WEB.pdf`, kind: 'pdf', pages: 769,
    bytes: 52104540, sha256: '7303513c1927b9b6d04d150502e769cc1821638a24c774e2f6bba82bf9875990', changes: true, topics: ['calculus', 'limits', 'derivatives', 'integration', 'optimization problems'] },
  { id: 'linear-algebra', title: 'Linear Algebra', authors: ['Jim Hefferon'], field: 'Mathematics', level: 'start', why: 'Vectors and matrices for graphics, robots, control and machine learning.',
    licence: 'GNU FDL or CC BY-SA 2.5', licenceAt: 'https://jheffero.w3.uvm.edu/linearalgebra/', home: 'https://hefferon.net/linearalgebra/', url: 'https://jheffero.w3.uvm.edu/linearalgebra/book.pdf', kind: 'pdf', pages: 525,
    bytes: 7626685, sha256: '5240f2782e645bc6351ad9eba69d8c19500142a5cca9c90450c17b3765a1a400', topics: ['matrices', 'vectors', 'eigenvalues', 'linear equations', 'determinant'] },
  { id: 'probability', title: 'Introduction to Probability', authors: ['Charles M. Grinstead', 'J. Laurie Snell'], field: 'Mathematics', level: 'next', why: 'Reason about chance in games, risks, simulations and noisy sensors.',
    licence: 'GNU FDL', licenceAt: 'https://math.dartmouth.edu/~prob/prob/prob.pdf', home: 'https://math.dartmouth.edu/~prob/prob/', url: 'https://math.dartmouth.edu/~prob/prob/prob.pdf', kind: 'pdf', pages: 518,
    bytes: 2993135, sha256: '763eab9894983ddfd6cd7f84685548d1515a9326a2d9fd015474534460551a5e', topics: ['probability', 'random variables', 'markov chain', 'bayes', 'monte carlo simulation'] },
  { id: 'statistics', title: 'Introductory Statistics 2e', authors: ['Barbara Illowsky', 'Susan Dean'], field: 'Mathematics', level: 'start', why: 'Plan a test, read your data, and know if a result is real or luck.',
    licence: 'CC BY-NC-SA 4.0', licenceAt: openstax('introductory-statistics-2e'), home: openstax('introductory-statistics-2e'), url: `${assets}introductory-statistics-2e_-_WEB.pdf`, kind: 'pdf', pages: 847,
    bytes: 23503369, sha256: 'a79a953b75e570030c74ea6f700b8bd70f41dc8c01bf4e9618e6a0adba3a382a', changes: true, topics: ['statistics', 'hypothesis testing', 'confidence interval', 'normal distribution', 'survey data', 'a/b test'] },
  { id: 'university-physics-1', title: 'University Physics Volume 1', authors: ['Samuel J. Ling', 'Jeff Sanny', 'William Moebs'], field: 'Physics', level: 'start', why: 'Forces, motion, energy and waves, for machines, vehicles and game physics.',
    licence: 'CC BY-NC-SA 4.0', licenceAt: openstax('university-physics-volume-1'), home: openstax('university-physics-volume-1'), url: `${assets}university-physics-volume-1_-_WEB.pdf`, kind: 'pdf', pages: 959,
    bytes: 81497906, sha256: '93652b69c43197d10dc83438b813b5f7515e61e7ea4336da8636ff902cb4aba8', changes: true, topics: ['mechanics', 'newtons laws', 'force motion', 'torque', 'energy', 'waves', 'game physics', 'pendulum'] },

  // ---------- games, graphics, web, design ----------
  { id: 'making-games', title: 'Making Games with Python & Pygame', authors: ['Al Sweigart'], field: 'Games and graphics', level: 'start', why: 'Small complete games in Python, such as a puzzle, a snake and falling blocks. From 2012.',
    licence: 'CC BY-NC-SA 3.0 US', licenceAt: 'https://inventwithpython.com/makinggames.pdf', home: 'https://inventwithpython.com/pygame/', url: 'https://inventwithpython.com/makinggames.pdf', kind: 'pdf', pages: 365,
    bytes: 4563284, sha256: 'da538577ef5be12f10fdaf4e2cc8f6fed1eb2826ff8181a8d094911fc9d9ef18', topics: ['game development', 'pygame', 'video game', 'make a game', '2d game', 'game loop', 'snake game'] },
  { id: 'computer-graphics', title: 'Introduction to Computer Graphics', authors: ['David J. Eck'], field: 'Games and graphics', level: 'next', why: 'Draw 2D and 3D scenes in the browser and on the desktop, with light and texture.',
    licence: 'CC BY-NC-SA 4.0', licenceAt: 'https://math.hws.edu/graphicsbook/', home: 'https://math.hws.edu/graphicsbook/', url: 'https://math.hws.edu/eck/cs424/downloads/graphicsbook-linked.pdf', kind: 'pdf', pages: 533,
    bytes: 6220567, sha256: '59c4dec3fa523c145ea04aa742e3226799e5060b13e1e85e4813c7803cfb009f', topics: ['computer graphics', 'webgl', 'opengl', 'three.js', '3d graphics', '3d rendering', 'shader', '3d game'] },
  { id: 'resilient-web-design', title: 'Resilient Web Design', authors: ['Jeremy Keith'], field: 'Web and design', level: 'start', why: 'Build web pages that still work on old phones and slow connections.',
    licence: 'CC BY-SA 4.0', licenceAt: 'https://resilientwebdesign.com/', home: 'https://resilientwebdesign.com/', url: 'https://www.dropbox.com/scl/fi/y6ygnp7371e7iianlnewj/ResilientWebDesign.epub?rlkey=z6bdlfduez5w8fpxvl2klaxsu&dl=1', kind: 'epub',
    bytes: 4389701, sha256: '0c899655f5f747513131a15c065952903426df56dbdd2de3f789fdaa2074189c', topics: ['web design', 'website', 'html css', 'progressive enhancement', 'responsive design'] },
  { id: 'shape-of-design', title: 'The Shape of Design', authors: ['Frank Chimero'], field: 'Web and design', level: 'start', why: 'Think about why you make something, and for whom, before how it looks.',
    licence: 'CC BY-NC-SA 3.0', licenceAt: 'https://shapeofdesignbook.com/', home: 'https://shapeofdesignbook.com/', url: 'https://shapeofdesignbook.com/download/tsod-1.01.epub', kind: 'epub',
    bytes: 2470213, sha256: '547ca1aa72174793fda688b64b7016d151e8859314ee40b766cde562381bf06a', topics: ['design process', 'graphic design', 'creative process', 'design thinking'] },

  // ---------- product and learning ----------
  { id: 'nasa-systems-engineering', title: 'NASA Systems Engineering Handbook', authors: ['NASA'], field: 'Product and business', level: 'deep', why: 'Turn a wish into requirements, tests and a machine that does its job.',
    licence: 'Public use permitted by NASA', licenceAt: 'https://ntrs.nasa.gov/citations/20170001761', home: 'https://ntrs.nasa.gov/citations/20170001761', url: 'https://ntrs.nasa.gov/api/citations/20170001761/downloads/20170001761.pdf', kind: 'pdf', pages: 356,
    bytes: 4122125, sha256: '3153ae2e53e29452d5997efafe280a5f05cd21b43a047e988a17e1dd5207a38e', topics: ['systems engineering', 'requirements', 'verification validation', 'project management', 'hardware product'] },
  { id: 'entrepreneurship', title: 'Entrepreneurship', authors: ['Michael Laverty', 'Chris Littel'], field: 'Product and business', level: 'start', why: 'Find out who needs your product, what it costs, and how to start a company.',
    licence: 'CC BY-NC-SA 4.0', licenceAt: openstax('entrepreneurship'), home: openstax('entrepreneurship'), url: `${assets}Entrepreneurship-WEB.pdf`, kind: 'pdf', pages: 631,
    bytes: 129375799, sha256: 'e2a29cee570f552360742956e9d27ef4df6aec35047d2cdc60b6b2cb24524613', changes: true, topics: ['startup', 'start a business', 'business model', 'business plan', 'market research', 'product idea', 'pitch'] },
  { id: 'college-success', title: 'College Success', authors: ['Amy Baldwin'], field: 'Learning', level: 'start', why: 'Learn better: plan your time, take notes, remember, and prepare for a test.',
    licence: 'CC BY-NC-SA 4.0', licenceAt: openstax('college-success'), home: openstax('college-success'), url: `${assets}college-success_-_WEB.pdf`, kind: 'pdf', pages: 417,
    bytes: 87510264, sha256: 'a22309438c12691cf91217fcd8afe65c0c2a1cf775f83d88c5d9759e1f0456d0', changes: true, topics: ['study skills', 'learning how to learn', 'note taking', 'time management', 'memory techniques', 'exam preparation'] },
]
