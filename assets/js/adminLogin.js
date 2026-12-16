const form = document.getElementById('adminLoginForm');
const button = document.getElementById('loginButton');
const errorMessage = document.getElementById('loginError');

form.addEventListener('submit', async event => {
  event.preventDefault();
  button.disabled = true;
  button.textContent = 'Signing in...';
  errorMessage.textContent = '';

  try {
    const response = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: document.getElementById('adminUsername').value,
        password: document.getElementById('adminPassword').value
      })
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Unable to sign in.');
    window.location.replace('/admin');
  } catch (error) {
    errorMessage.textContent = error.message;
    button.disabled = false;
    button.textContent = 'Sign in';
  }
});
