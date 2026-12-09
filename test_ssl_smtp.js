const net = require('net');
const tls = require('tls');
require('dotenv').config({ path: 'c:/Users/daware.R.D/Desktop/Plumbing-Service-Management-System/backend/.env' });

const user = (process.env.EMAIL_USER || '').trim();
const pass = (process.env.EMAIL_APP_PASSWORD || '').replace(/\s+/g, '');
const targetRecipient = process.argv[2] || 'dawaredilip115@gmail.com';

console.log('Testing SMTP connection to smtp.gmail.com:465 with direct SSL...');
console.log('Sending from:', user);
console.log('Sending to:', targetRecipient);

const socket = tls.connect(
  {
    host: 'smtp.gmail.com',
    port: 465,
    rejectUnauthorized: false,
  },
  () => {
    console.log('[OK] Direct SSL connected to smtp.gmail.com:465');
  }
);

let step = 0;

function send(cmd) {
  console.log('>>> ' + cmd);
  socket.write(cmd + '\r\n');
}

socket.on('data', (data) => {
  const line = data.toString();
  console.log('<<< ' + line.trim());

  if (step === 0 && line.startsWith('220')) {
    step = 1;
    send('EHLO localhost');
  } else if (step === 1 && line.includes('250 AUTH')) {
    step = 2;
    send('AUTH LOGIN');
  } else if (step === 2 && line.startsWith('334')) {
    step = 3;
    send(Buffer.from(user).toString('base64'));
  } else if (step === 3 && line.startsWith('334')) {
    step = 4;
    send(Buffer.from(pass).toString('base64'));
  } else if (step === 4 && line.startsWith('235')) {
    console.log('[SUCCESS] Gmail authentication passed!');
    step = 5;
    send(`MAIL FROM:<${user}>`);
  } else if (step === 5 && line.startsWith('250')) {
    step = 6;
    send(`RCPT TO:<${targetRecipient}>`);
  } else if (step === 6 && line.startsWith('250')) {
    step = 7;
    send('DATA');
  } else if (step === 7 && line.startsWith('354')) {
    step = 8;
    const emailBody = [
      `From: "AquaPro Services" <${user}>`,
      `To: <${targetRecipient}>`,
      `Subject: AquaPro Real Dynamic OTP Test`,
      `MIME-Version: 1.0`,
      `Content-Type: text/html; charset=UTF-8`,
      `Date: ${new Date().toUTCString()}`,
      ``,
      `<h2>AquaPro Real OTP Test</h2><p>Your verification code is: <b style="font-size:24px;color:#1976D2;">741852</b></p>`,
      `.`,
    ].join('\r\n');
    send(emailBody);
  } else if (step === 8 && line.startsWith('250')) {
    console.log('[SUCCESS] EMAIL DISPATCHED TO ' + targetRecipient + ' SUCCESSFULLY!');
    send('QUIT');
    socket.end();
  } else if (line.startsWith('5') || line.startsWith('4')) {
    console.error('[ERROR RESPONSE]:', line);
    socket.end();
  }
});

socket.on('error', (err) => {
  console.error('[SOCKET ERROR]:', err);
});
