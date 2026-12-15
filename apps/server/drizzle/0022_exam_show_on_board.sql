-- 考试配置支持设置是否展示在前端作业板上
ALTER TABLE `exams` ADD COLUMN `show_on_board` tinyint(1) NOT NULL DEFAULT 1 AFTER `status`;
