const BasePage = require('./BasePage');

class LoginPage extends BasePage {
  async waitLoaded() {
    await this.waitForText('Sign in to FocusShield AI', 15000);
  }

  async openCreateAccount() {
    await this.tapText('Create Account');
  }

  async login(email, password) {
    await this.waitLoaded();
    const fields = await this.getAllEditTexts();
    await fields[0].clearValue();
    await fields[0].setValue(email);
    await fields[1].clearValue();
    await fields[1].setValue(password);
    try {
      await this.driver.hideKeyboard();
    } catch {}
    await this.scrollAndTapText('Sign In');
  }
}

module.exports = LoginPage;
