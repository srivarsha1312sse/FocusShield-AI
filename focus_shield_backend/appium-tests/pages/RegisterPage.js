const BasePage = require('./BasePage');

class RegisterPage extends BasePage {
  async waitLoaded() {
    await this.waitForText('Join FocusShield AI today', 15000);
  }

  async register(name, email, password) {
    await this.waitLoaded();
    const fields = await this.getAllEditTexts();
    await fields[0].setValue(name);
    await fields[1].setValue(email);
    await fields[2].setValue(password);
    await fields[3].setValue(password);
    try {
      await this.driver.hideKeyboard();
    } catch {}

    const checkbox = this.driver.$('//android.widget.CheckBox');
    await checkbox.waitForDisplayed({ timeout: 5000 });
    await checkbox.click();

    await this.scrollAndTapText('Create Account');
  }
}

module.exports = RegisterPage;
