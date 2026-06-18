// Utility functions for storage management
const Storage = {
  async get(key) {
    return new Promise((resolve) => {
      chrome.storage.local.get(key, (result) => resolve(result[key]));
    });
  },
  
  async set(key, value) {
    return new Promise((resolve) => {
      chrome.storage.local.set({ [key]: value }, resolve);
    });
  },
  
  async getSync(key) {
    return new Promise((resolve) => {
      chrome.storage.sync.get(key, (result) => resolve(result[key]));
    });
  },
  
  async setSync(key, value) {
    return new Promise((resolve) => {
      chrome.storage.sync.set({ [key]: value }, resolve);
    });
  },
  
  async getCredentials() {
    const nim = await this.getSync('nim');
    const pic = await this.getSync('pic');
    return { nim, pic };
  },
  
  async saveCredentials(nim, pic) {
    await this.setSync('nim', nim);
    await this.setSync('pic', pic);
  },

  async getProfile() {
    return await this.get('profile');
  },

  async setProfile(profile) {
    await this.set('profile', profile);
  },

  async getApiToken() {
    return await this.get('apiToken');
  },

  async setApiToken(tokenData) {
    await this.set('apiToken', tokenData);
  }
};