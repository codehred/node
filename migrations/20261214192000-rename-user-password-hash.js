'use strict';

module.exports = {
  async up(queryInterface) {
    const columns = await queryInterface.describeTable('Users');
    if (columns.password && !columns.passwordHash) {
      await queryInterface.renameColumn('Users', 'password', 'passwordHash');
    }
  },

  async down(queryInterface) {
    const columns = await queryInterface.describeTable('Users');
    if (columns.passwordHash && !columns.password) {
      await queryInterface.renameColumn('Users', 'passwordHash', 'password');
    }
  }
};
